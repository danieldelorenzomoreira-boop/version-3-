from __future__ import annotations

from datetime import date, datetime, timedelta
from math import atan2, ceil, cos, radians, sin, sqrt
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

try:
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2
    from ortools.sat.python import cp_model
except ImportError:  # pragma: no cover - deployment dependency guard
    pywrapcp = None
    routing_enums_pb2 = None
    cp_model = None


ROOT = Path(__file__).resolve().parents[1]
POLICY = {
    "regular_rest_hours": 10,
    "standby_rest_hours": 12,
    "pt_hard_cap": 30,
    "ft_hard_cap": 60,
    "ft_regular_hours": 40,
    "ot_multiplier": 1.5,
    "ft_standby_share_percent": 33,
    "standby_weekly_hours": 8,
    "standby_gap_hours": 12,
    "weekly_start_drift_hours": 6,
    "ot_soft_cap": 40,
    "pt_soft_cap": 28,
    "pt_standby_buffer_hours": 10,
    "route_switch_penalty": 250,
    "used_bid_penalty": 1000000000,
    "pt_bid_penalty": 50000,
    "risk_penalty": {1: 100000, 2: 400000, 3: 800000, 4: 2000000, 5: 100000000},
}

app = FastAPI(title="Schedule Optimization Tool API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def minutes(value: Any) -> int:
    text = str(value or "00:00").strip().lower()
    suffix = ""
    if text.endswith("am") or text.endswith("pm"):
        suffix = text[-2:]
        text = text[:-2].strip()
    parts = text.split(":")
    hours = int(parts[0])
    mins = int(parts[1]) if len(parts) > 1 else 0
    if suffix == "pm" and hours < 12:
        hours += 12
    if suffix == "am" and hours == 12:
        hours = 0
    return hours * 60 + mins


def parse_date(value: str) -> date:
    return datetime.strptime(value, "%Y-%m-%d").date()


def week_key(value: str) -> str:
    day = parse_date(value)
    return (day - timedelta(days=day.weekday())).isoformat()


def duration_hours(shift: dict[str, Any]) -> int:
    if shift.get("isStandby"):
        return POLICY["standby_weekly_hours"]
    start = minutes(shift.get("start"))
    end = minutes(shift.get("end"))
    raw = end - start if end > start else end + 1440 - start
    return max(1, round(raw / 60))


def gap_minutes(shift: dict[str, Any]) -> int:
    if shift.get("isStandby"):
        return POLICY["standby_gap_hours"] * 60
    return duration_hours(shift) * 60


def absolute_start(shift: dict[str, Any]) -> int:
    return parse_date(shift["date"]).toordinal() * 1440 + minutes(shift["start"])


def rest_conflict(left: dict[str, Any], right: dict[str, Any]) -> bool:
    left_start = absolute_start(left)
    right_start = absolute_start(right)
    left_end = left_start + gap_minutes(left)
    right_end = right_start + gap_minutes(right)
    required = (
        POLICY["standby_rest_hours"]
        if left.get("isStandby") or right.get("isStandby")
        else POLICY["regular_rest_hours"]
    ) * 60
    if left_end <= right_start:
        return right_start - left_end < required
    if right_end <= left_start:
        return left_start - right_end < required
    return True


def pair_and(model: Any, left: Any, right: Any, name: str) -> Any:
    both = model.NewBoolVar(name)
    model.Add(both <= left)
    model.Add(both <= right)
    model.Add(both >= left + right - 1)
    return both


def candidate_bid_count(shifts: list[dict[str, Any]]) -> int:
    if not shifts:
        return 1
    by_date: dict[str, int] = {}
    by_week: dict[str, int] = {}
    for shift in shifts:
        by_date[shift["date"]] = by_date.get(shift["date"], 0) + 1
        by_week[shift["week"]] = by_week.get(shift["week"], 0) + int(shift["scheduledHours"])
    max_daily_runs = max(by_date.values() or [1])
    max_weekly_hours = max(by_week.values() or [1])
    minimum_by_hours = ceil(max_weekly_hours / POLICY["ft_hard_cap"])
    buffer = max(20, ceil(max_daily_runs * 0.25))
    return max(1, min(300, max(max_daily_runs, minimum_by_hours) + buffer))


def auto_bid_people(payload: dict[str, Any], shifts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    requested_count = int(payload.get("fullTimeDriverCount", payload.get("driverCount", 0)) or 0)
    count = max(1, min(300, requested_count or candidate_bid_count(shifts)))
    ft_rate = float(payload.get("fullTimeRate", 30))
    pt_rate = float(payload.get("partTimeRate", 24))
    return [
        {
            "id": f"BID-{index + 1}",
            "name": f"Bid {index + 1}",
            "skills": ["driver", "general"],
            "employmentType": "AUTO",
            "fullTimeRate": ft_rate,
            "partTimeRate": pt_rate,
            "hourlyRate": ft_rate,
            "maxHours": POLICY["ft_hard_cap"],
            "weeklyGuarantee": 0,
            "unavailable": [],
        }
        for index in range(count)
    ]


def hmap_schedule(payload: dict[str, Any]) -> dict[str, Any]:
    if cp_model is None:
        raise HTTPException(status_code=503, detail="OR-Tools is not installed on this server.")

    model = cp_model.CpModel()
    source_shifts = payload.get("shifts", [])
    people = payload.get("people", [])
    shifts: list[dict[str, Any]] = []
    for shift in source_shifts:
        for slot in range(int(shift.get("demand", 1))):
            expanded = dict(shift)
            expanded["slot"] = slot + 1
            expanded["week"] = shift.get("week") or week_key(shift["date"])
            expanded["scheduledHours"] = duration_hours(expanded)
            shifts.append(expanded)

    if not shifts:
        return {
            "assignments": [],
            "routes": [],
            "kpis": {"coverage": 0, "unfilled": 0, "travel": 0, "score": 0, "softCost": 0, "hardViolations": 0},
        }
    if not people:
        people = auto_bid_people(payload, shifts)

    weeks = sorted({shift["week"] for shift in shifts})
    dates = sorted({shift["date"] for shift in shifts})
    objective = []
    x: dict[tuple[int, int], Any] = {}
    auto_type_vars: dict[int, Any] = {}

    for s, shift in enumerate(shifts):
        for p, person in enumerate(people):
            skills = set(person.get("skills", []))
            has_skill = shift.get("role") in skills or "general" in skills
            available = shift.get("date") not in set(person.get("unavailable", []))
            if has_skill and available:
                x[(s, p)] = model.NewBoolVar(f"assign_s{s}_p{p}")

    for s, shift in enumerate(shifts):
        eligible = [x[(s, p)] for p in range(len(people)) if (s, p) in x]
        model.Add(sum(eligible) == 1)

    bid_used_vars = []
    for p, person in enumerate(people):
        person_type = person.get("employmentType", "FT")
        is_auto_type = person_type == "AUTO"
        default_cap = POLICY["pt_hard_cap"] if person_type == "PT" else POLICY["ft_hard_cap"]
        hard_cap = min(int(person.get("maxHours", default_cap)), default_cap)
        if is_auto_type:
            hard_cap = POLICY["ft_hard_cap"]
        person_assignments = [x[(s, p)] for s in range(len(shifts)) if (s, p) in x]
        bid_used = model.NewBoolVar(f"bid_used_p{p}")
        bid_is_pt = model.NewBoolVar(f"bid_is_pt_p{p}") if is_auto_type else None
        if bid_is_pt is not None:
            auto_type_vars[p] = bid_is_pt
        if person_assignments:
            for assignment in person_assignments:
                model.Add(bid_used >= assignment)
            model.Add(bid_used <= sum(person_assignments))
        else:
            model.Add(bid_used == 0)
        bid_used_vars.append(bid_used)
        objective.append(bid_used * POLICY["used_bid_penalty"])
        if bid_is_pt is not None:
            model.Add(bid_is_pt <= bid_used)
            objective.append(bid_is_pt * POLICY["pt_bid_penalty"])

        day_used: dict[str, Any] = {}
        standby_day: dict[str, Any] = {}
        for shift_date in dates:
            day_vars = [x[(s, p)] for s, shift in enumerate(shifts) if shift["date"] == shift_date and (s, p) in x]
            standby_vars = [
                x[(s, p)]
                for s, shift in enumerate(shifts)
                if shift["date"] == shift_date and shift.get("isStandby") and (s, p) in x
            ]
            if day_vars:
                model.Add(sum(day_vars) <= 1)
            used = model.NewBoolVar(f"used_p{p}_{shift_date}")
            standby = model.NewBoolVar(f"standby_p{p}_{shift_date}")
            if day_vars:
                model.Add(used == sum(day_vars))
            else:
                model.Add(used == 0)
            if standby_vars:
                model.Add(standby == sum(standby_vars))
            else:
                model.Add(standby == 0)
            day_used[shift_date] = used
            standby_day[shift_date] = standby

        if person_type == "FT":
            model.Add(sum(standby_day.values()) * 100 <= sum(day_used.values()) * POLICY["ft_standby_share_percent"])
        elif bid_is_pt is not None:
            model.Add(sum(standby_day.values()) * 100 <= sum(day_used.values()) * POLICY["ft_standby_share_percent"]).OnlyEnforceIf(bid_is_pt.Not())

        for left in range(len(shifts)):
            for right in range(left + 1, len(shifts)):
                if (left, p) not in x or (right, p) not in x:
                    continue
                same_week = shifts[left]["week"] == shifts[right]["week"]
                start_drift = abs(minutes(shifts[left]["start"]) - minutes(shifts[right]["start"])) > (
                    POLICY["weekly_start_drift_hours"] * 60
                )
                if rest_conflict(shifts[left], shifts[right]) or (same_week and start_drift):
                    model.Add(x[(left, p)] + x[(right, p)] <= 1)

        for current_week in weeks:
            week_terms = [
                (s, shift, x[(s, p)])
                for s, shift in enumerate(shifts)
                if shift["week"] == current_week and (s, p) in x
            ]
            week_hours = sum(var * int(shift["scheduledHours"]) for _, shift, var in week_terms)
            model.Add(week_hours <= hard_cap)
            if bid_is_pt is not None:
                model.Add(week_hours <= POLICY["pt_hard_cap"]).OnlyEnforceIf(bid_is_pt)
                ft_rate_cents = int(round(float(person.get("fullTimeRate", payload.get("fullTimeRate", 30))) * 100))
                pt_rate_cents = int(round(float(person.get("partTimeRate", payload.get("partTimeRate", 24))) * 100))
                ft_week_hours = model.NewIntVar(0, POLICY["ft_hard_cap"], f"ft_hours_p{p}_{current_week}")
                pt_week_hours = model.NewIntVar(0, POLICY["ft_hard_cap"], f"pt_hours_p{p}_{current_week}")
                model.Add(ft_week_hours == week_hours).OnlyEnforceIf(bid_is_pt.Not())
                model.Add(ft_week_hours == 0).OnlyEnforceIf(bid_is_pt)
                model.Add(pt_week_hours == week_hours).OnlyEnforceIf(bid_is_pt)
                model.Add(pt_week_hours == 0).OnlyEnforceIf(bid_is_pt.Not())
                objective.append(ft_week_hours * ft_rate_cents)
                objective.append(pt_week_hours * pt_rate_cents)

                over40 = model.NewIntVar(0, POLICY["ft_hard_cap"], f"over40_p{p}_{current_week}")
                model.AddMaxEquality(over40, [ft_week_hours - POLICY["ot_soft_cap"], 0])
                overtime_premium_cents = int(round(ft_rate_cents * (POLICY["ot_multiplier"] - 1)))
                objective.append(over40 * overtime_premium_cents)

                over_pt = model.NewIntVar(0, POLICY["pt_hard_cap"], f"over_pt_p{p}_{current_week}")
                model.AddMaxEquality(over_pt, [pt_week_hours - POLICY["pt_soft_cap"], 0])
                objective.append(over_pt * 10)

                standby_week = model.NewBoolVar(f"standby_week_p{p}_{current_week}")
                standby_vars = [var for _, shift, var in week_terms if shift.get("isStandby")]
                if standby_vars:
                    model.Add(standby_week <= sum(standby_vars))
                    for standby_var in standby_vars:
                        model.Add(standby_week >= standby_var)
                else:
                    model.Add(standby_week == 0)
                buffer = model.NewIntVar(0, POLICY["pt_hard_cap"], f"pt_buffer_p{p}_{current_week}")
                model.AddMaxEquality(buffer, [pt_week_hours - (POLICY["pt_hard_cap"] - POLICY["pt_standby_buffer_hours"]), 0])
                gated = model.NewIntVar(0, POLICY["pt_hard_cap"], f"pt_buffer_gated_p{p}_{current_week}")
                model.Add(gated <= buffer)
                model.Add(gated <= POLICY["pt_hard_cap"] * standby_week)
                model.Add(gated >= buffer - POLICY["pt_hard_cap"] * (1 - standby_week))
                objective.append(gated * 10)
            else:
                hourly_rate_cents = int(round(float(person.get("hourlyRate", 24 if person_type == "PT" else 30)) * 100))
                objective.append(week_hours * hourly_rate_cents)

                over40 = model.NewIntVar(0, hard_cap, f"over40_p{p}_{current_week}")
                model.AddMaxEquality(over40, [week_hours - POLICY["ot_soft_cap"], 0])
                if person_type == "FT":
                    overtime_premium_cents = int(round(hourly_rate_cents * (POLICY["ot_multiplier"] - 1)))
                    objective.append(over40 * overtime_premium_cents)
                else:
                    objective.append(over40 * 50)

            if person_type == "PT":
                over_pt = model.NewIntVar(0, hard_cap, f"over_pt_p{p}_{current_week}")
                model.AddMaxEquality(over_pt, [week_hours - POLICY["pt_soft_cap"], 0])
                objective.append(over_pt * 10)

                standby_week = model.NewBoolVar(f"standby_week_p{p}_{current_week}")
                standby_vars = [var for _, shift, var in week_terms if shift.get("isStandby")]
                if standby_vars:
                    model.Add(standby_week <= sum(standby_vars))
                    for standby_var in standby_vars:
                        model.Add(standby_week >= standby_var)
                else:
                    model.Add(standby_week == 0)
                buffer = model.NewIntVar(0, hard_cap, f"pt_buffer_p{p}_{current_week}")
                model.AddMaxEquality(buffer, [week_hours - (POLICY["pt_hard_cap"] - POLICY["pt_standby_buffer_hours"]), 0])
                gated = model.NewIntVar(0, hard_cap, f"pt_buffer_gated_p{p}_{current_week}")
                model.Add(gated <= buffer)
                model.Add(gated <= hard_cap * standby_week)
                model.Add(gated >= buffer - hard_cap * (1 - standby_week))
                objective.append(gated * 10)

            guarantee = int(person.get("weeklyGuarantee", 0))
            if guarantee:
                short = model.NewIntVar(0, guarantee, f"short_p{p}_{current_week}")
                model.AddMaxEquality(short, [guarantee - week_hours, 0])
                objective.append(short * 80)

            week_dates = [shift_date for shift_date in dates if week_key(shift_date) == current_week]
            for index, shift_date in enumerate(week_dates):
                if index == 0 or index == len(week_dates) - 1:
                    continue
                left = day_used[week_dates[index - 1]]
                middle = day_used[shift_date]
                right = day_used[week_dates[index + 1]]
                isolated = model.NewBoolVar(f"isolated_off_p{p}_{shift_date}")
                model.Add(isolated <= left)
                model.Add(isolated <= right)
                model.Add(isolated <= 1 - middle)
                model.Add(isolated >= left + right - middle - 1)
                objective.append(isolated * 15)

        for left in range(len(shifts)):
            for right in range(left + 1, len(shifts)):
                if (left, p) not in x or (right, p) not in x:
                    continue
                if parse_date(shifts[right]["date"]).toordinal() - parse_date(shifts[left]["date"]).toordinal() == 1:
                    if shifts[left].get("location") != shifts[right].get("location"):
                        switched = pair_and(model, x[(left, p)], x[(right, p)], f"route_switch_p{p}_{left}_{right}")
                        objective.append(switched * POLICY["route_switch_penalty"])
                    diff = abs(minutes(shifts[right]["start"]) - minutes(shifts[left]["start"])) / 60
                    penalty = round((diff**2) * 0.24 * 100)
                    if penalty:
                        both = pair_and(model, x[(left, p)], x[(right, p)], f"start_var_p{p}_{left}_{right}")
                        objective.append(both * penalty)

    model.Minimize(sum(objective))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = int(payload.get("timeLimitSeconds", 30))
    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise HTTPException(status_code=409, detail="No feasible schedule satisfies the hard constraints.")

    for p, person in enumerate(people):
        if p in auto_type_vars:
            resolved_type = "PT" if solver.Value(auto_type_vars[p]) else "FT"
            person["employmentType"] = resolved_type
            person["hourlyRate"] = float(
                person.get("partTimeRate" if resolved_type == "PT" else "fullTimeRate", payload.get("partTimeRate" if resolved_type == "PT" else "fullTimeRate", 24 if resolved_type == "PT" else 30))
            )
            person["maxHours"] = POLICY["pt_hard_cap"] if resolved_type == "PT" else POLICY["ft_hard_cap"]

    assignments = []
    unfilled = 0
    used_bid_names = set()
    for s, shift in enumerate(shifts):
        assigned_to = "UNFILLED"
        assigned_type = ""
        for p, person in enumerate(people):
            if (s, p) in x and solver.Value(x[(s, p)]):
                assigned_to = person["name"]
                assigned_type = person.get("employmentType", "")
        if assigned_to == "UNFILLED":
            unfilled += 1
        else:
            used_bid_names.add(assigned_to)
        assignments.append(
            {
                "shift": shift["id"],
                "slot": shift["slot"],
                "date": shift["date"],
                "time": f'{shift["start"]}-{shift["end"]}',
                "role": shift["role"],
                "run": shift.get("runType", "regular"),
                "risk": shift.get("risk", 3),
                "location": shift.get("location", ""),
                "bid": assigned_to if assigned_to != "UNFILLED" else "UNASSIGNED",
                "type": assigned_type,
                "assigned_to": assigned_to,
                "hours": shift["scheduledHours"],
                "start": shift.get("start", ""),
                "end": shift.get("end", ""),
                "pull_out": shift.get("pullOut", shift.get("pull_out", "")),
                "lunch_out": shift.get("lunchOut", shift.get("lunch_out", "")),
                "lunch_in": shift.get("lunchIn", shift.get("lunch_in", "")),
                "schedule": shift.get("schedule", ""),
                "status": "OK" if assigned_to != "UNFILLED" else "SOFT MISS",
            }
        )

    coverage = (len(shifts) - unfilled) / len(shifts) if shifts else 0
    labor_cost = estimate_labor_cost(assignments, people)
    used_full_time_bids = len([person for person in people if person.get("name") in used_bid_names and person.get("employmentType") == "FT"])
    used_part_time_bids = len([person for person in people if person.get("name") in used_bid_names and person.get("employmentType") == "PT"])
    return {
        "assignments": assignments,
        "routes": [],
        "kpis": {
            "coverage": coverage,
            "unfilled": unfilled,
            "travel": 0,
            "score": round(coverage * 100 - labor_cost, 2),
            "softCost": round(labor_cost, 2),
            "laborCost": round(labor_cost, 2),
            "usedBids": len(used_bid_names),
            "usedFullTimeBids": used_full_time_bids,
            "usedPartTimeBids": used_part_time_bids,
            "mvpMix": f"{used_full_time_bids} FT / {used_part_time_bids} PT",
            "availableBids": len(people),
            "hardViolations": 0,
        },
    }


def estimate_labor_cost(assignments: list[dict[str, Any]], people: list[dict[str, Any]]) -> float:
    people_by_name = {person.get("name"): person for person in people}
    hours_by_bid_week: dict[tuple[str, str], float] = {}
    for assignment in assignments:
        bid = assignment.get("bid")
        if not bid or bid == "UNASSIGNED":
            continue
        key = (bid, week_key(assignment["date"]))
        hours_by_bid_week[key] = hours_by_bid_week.get(key, 0.0) + float(assignment.get("hours", 0))

    total = 0.0
    for (bid, _week), hours in hours_by_bid_week.items():
        person = people_by_name.get(bid, {})
        person_type = person.get("employmentType", "FT")
        rate = float(person.get("hourlyRate", 24 if person_type == "PT" else 30))
        if person_type == "FT":
            total += min(hours, POLICY["ft_regular_hours"]) * rate
            total += max(0, hours - POLICY["ft_regular_hours"]) * rate * POLICY["ot_multiplier"]
        else:
            total += hours * rate
    return total


def miles(left: dict[str, Any], right: dict[str, Any]) -> float:
    radius = 3958.8
    lat1 = radians(float(left["lat"]))
    lat2 = radians(float(right["lat"]))
    dlat = lat2 - lat1
    dlng = radians(float(right["lng"]) - float(left["lng"]))
    h = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlng / 2) ** 2
    return radius * 2 * atan2(sqrt(h), sqrt(1 - h))


def hmap_routes(payload: dict[str, Any]) -> dict[str, Any]:
    if pywrapcp is None or routing_enums_pb2 is None:
        raise HTTPException(status_code=503, detail="OR-Tools is not installed on this server.")

    stops = payload.get("stops", [])
    vehicles = payload.get("vehicles", [])
    if not stops:
        return {
            "assignments": [],
            "routes": [],
            "kpis": {"coverage": 0, "unfilled": 0, "travel": 0, "score": 0, "softCost": 0, "hardViolations": 0},
        }
    if not vehicles:
        first = stops[0]
        vehicles = [{"id": "VEHICLE-1", "capacity": 999, "startLat": first["lat"], "startLng": first["lng"]}]

    depot = {"id": "depot", "lat": vehicles[0]["startLat"], "lng": vehicles[0]["startLng"], "demand": 0}
    nodes = [depot] + stops
    manager = pywrapcp.RoutingIndexManager(len(nodes), len(vehicles), 0)
    routing = pywrapcp.RoutingModel(manager)

    def distance_callback(from_index: int, to_index: int) -> int:
        return int(miles(nodes[manager.IndexToNode(from_index)], nodes[manager.IndexToNode(to_index)]) * 100)

    transit = routing.RegisterTransitCallback(distance_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit)

    demands = [int(node.get("demand", 0)) for node in nodes]

    def demand_callback(from_index: int) -> int:
        return demands[manager.IndexToNode(from_index)]

    demand = routing.RegisterUnaryTransitCallback(demand_callback)
    routing.AddDimensionWithVehicleCapacity(
        demand,
        0,
        [int(vehicle.get("capacity", 999)) for vehicle in vehicles],
        True,
        "Capacity",
    )

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.seconds = int(payload.get("timeLimitSeconds", 20))
    solution = routing.SolveWithParameters(params)
    if not solution:
        raise HTTPException(status_code=409, detail="No feasible route satisfies the hard constraints.")

    routes = []
    assigned_stop_ids = set()
    total_travel = 0.0
    for vehicle_index, vehicle in enumerate(vehicles):
        index = routing.Start(vehicle_index)
        route_stops = []
        route_travel = 0.0
        load = 0
        while not routing.IsEnd(index):
            node_index = manager.IndexToNode(index)
            if node_index > 0:
                stop = stops[node_index - 1]
                route_stops.append(stop)
                assigned_stop_ids.add(stop["id"])
                load += int(stop.get("demand", 0))
            previous = index
            index = solution.Value(routing.NextVar(index))
            leg = routing.GetArcCostForVehicle(previous, index, vehicle_index) / 100
            route_travel += leg
            total_travel += leg
        routes.append(
            {
                "vehicleId": vehicle.get("id", f"VEHICLE-{vehicle_index + 1}"),
                "load": load,
                "capacity": vehicle.get("capacity", 999),
                "travel": round(route_travel, 2),
                "stops": route_stops,
            }
        )

    unfilled = len([stop for stop in stops if stop["id"] not in assigned_stop_ids])
    coverage = (len(stops) - unfilled) / len(stops)
    return {
        "assignments": [],
        "routes": routes,
        "kpis": {
            "coverage": coverage,
            "unfilled": unfilled,
            "travel": round(total_travel, 2),
            "score": round(coverage * 100 - total_travel, 2),
            "softCost": 0,
            "hardViolations": 0,
        },
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "ortools": cp_model is not None and pywrapcp is not None}


@app.post("/api/optimize")
def optimize(payload: dict[str, Any]) -> dict[str, Any]:
    mode = payload.get("mode", "scheduling")
    if mode == "routing":
        return hmap_routes(payload)
    if mode == "hybrid":
        schedule = hmap_schedule(payload)
        routes = hmap_routes(payload) if payload.get("stops") else {"routes": [], "kpis": {"coverage": 0, "unfilled": 0, "travel": 0, "score": 0}}
        return {
            "assignments": schedule["assignments"],
            "routes": routes["routes"],
            "kpis": {
                "coverage": (schedule["kpis"]["coverage"] + routes["kpis"]["coverage"]) / 2,
                "unfilled": schedule["kpis"]["unfilled"] + routes["kpis"]["unfilled"],
                "travel": routes["kpis"]["travel"],
                "score": schedule["kpis"]["score"] + routes["kpis"]["score"],
                "softCost": schedule["kpis"]["softCost"],
                "hardViolations": schedule["kpis"]["hardViolations"],
            },
        }
    return hmap_schedule(payload)


app.mount("/assets", StaticFiles(directory=ROOT / "assets"), name="assets")
app.mount("/static", StaticFiles(directory=ROOT), name="static")


@app.get("/{path:path}")
def spa(path: str) -> FileResponse:
    target = ROOT / path
    if path and target.is_file() and target.parent == ROOT:
        return FileResponse(target)
    return FileResponse(ROOT / "index.html")
