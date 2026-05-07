const state = {
  mode: "scheduling",
  fullTimeDriverCount: 0,
  partTimeDriverCount: 0,
  fullTimeRate: 30,
  partTimeRate: 24,
  uploads: {
    shifts: [],
    resources: [],
    routes: [],
  },
  normalized: {
    shifts: [],
    people: [],
    stops: [],
    vehicles: [],
  },
  result: null,
};

const els = {
  loadSample: document.querySelector("#loadSample"),
  downloadProject: document.querySelector("#downloadProject"),
  clearProject: document.querySelector("#clearProject"),
  schemaToggle: document.querySelector("#schemaToggle"),
  schemaPanel: document.querySelector("#schemaPanel"),
  shiftUpload: document.querySelector("#shiftUpload"),
  routeUpload: document.querySelector("#routeUpload"),
  shiftFileName: document.querySelector("#shiftFileName"),
  routeFileName: document.querySelector("#routeFileName"),
  fullTimeRate: document.querySelector("#fullTimeRate"),
  partTimeRate: document.querySelector("#partTimeRate"),
  bidSummaryTable: document.querySelector("#bidSummaryTable"),
  summaryStrip: document.querySelector("#summaryStrip"),
  validationPill: document.querySelector("#validationPill"),
  inputTable: document.querySelector("#inputTable"),
  checkList: document.querySelector("#checkList"),
  optimizerSubhead: document.querySelector("#optimizerSubhead"),
  runOptimize: document.querySelector("#runOptimize"),
  scheduleMap: document.querySelector("#scheduleMap"),
  routeCanvas: document.querySelector("#routeCanvas"),
  kpiGrid: document.querySelector("#kpiGrid"),
  resultStatus: document.querySelector("#resultStatus"),
  resultTable: document.querySelector("#resultTable"),
  downloadResults: document.querySelector("#downloadResults"),
  pythonOutput: document.querySelector("#pythonOutput"),
  copyPython: document.querySelector("#copyPython"),
  downloadPython: document.querySelector("#downloadPython"),
  toast: document.querySelector("#toast"),
  coverageWeight: document.querySelector("#coverageWeight"),
  fairnessWeight: document.querySelector("#fairnessWeight"),
  travelWeight: document.querySelector("#travelWeight"),
  respectAvailability: document.querySelector("#respectAvailability"),
  respectCapacity: document.querySelector("#respectCapacity"),
};

const sampleData = {
  shifts: [
    { id: "R-100", date: "2026-05-11", start: "08:00", end: "14:00", role: "driver", location: "North", demand: 1, run_type: "regular", risk: 5 },
    { id: "R-101", date: "2026-05-11", start: "15:00", end: "21:00", role: "driver", location: "North", demand: 1, run_type: "regular", risk: 4 },
    { id: "R-102", date: "2026-05-12", start: "07:00", end: "15:00", role: "driver", location: "West", demand: 1, run_type: "regular", risk: 3 },
    { id: "SB-103", date: "2026-05-12", start: "20:00", end: "08:00", role: "driver", location: "South", demand: 1, run_type: "standby", risk: 4 },
    { id: "R-104", date: "2026-05-13", start: "09:00", end: "17:00", role: "driver", location: "HQ", demand: 1, run_type: "regular", risk: 2 },
    { id: "SB-105", date: "2026-05-14", start: "19:00", end: "07:00", role: "driver", location: "West", demand: 1, run_type: "standby", risk: 3 },
  ],
  resources: [],
  routes: [],
};

const CONSTRAINT_POLICY = {
  regularRestHours: 10,
  standbyRestHours: 12,
  ptHardCapHours: 30,
  ftHardCapHours: 60,
  ftRegularHours: 40,
  otMultiplier: 1.5,
  ftStandbyShare: 0.33,
  standbyWeeklyHours: 8,
  standbyGapHours: 12,
  weeklyStartDriftHours: 6,
  overtimeSoftCapHours: 40,
  ptSoftCapHours: 28,
  ptStandbyBufferHours: 10,
  isolatedDayOffPenalty: 0.15,
  guaranteePenaltyPerHour: 0.8,
  overtimePenaltyPerHour: 0.5,
  ptOverPenaltyPerHour: 0.1,
  ptStandbyBufferPenalty: 0.1,
  startVariancePenalty: 0.24,
  routeSwitchPenalty: 2.5,
  usedBidPenalty: 100000,
  ptBidPenalty: 500,
  uncoveredRiskPenalty: {
    1: 1000,
    2: 4000,
    3: 8000,
    4: 20000,
    5: 100000,
  },
};

const DEFAULT_PLANNING_WEEK_START = "2026-05-11";

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function keyLookup(row, keys, fallback = "") {
  const normalized = Object.entries(row || {}).reduce((acc, [key, value]) => {
    acc[String(key).trim().toLowerCase()] = value;
    return acc;
  }, {});
  for (const key of keys) {
    const found = normalized[String(key).toLowerCase()];
    if (found !== undefined && found !== null && String(found).trim() !== "") {
      return found;
    }
  }
  return fallback;
}

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asList(value) {
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return String(value || "")
    .split(/[|;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function asBoolean(value) {
  if (typeof value === "boolean") return value;
  const text = String(value || "").trim().toLowerCase();
  return ["1", "true", "yes", "y", "standby", "on_call", "on-call"].includes(text);
}

function addDays(value, offset) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dayOffsetsFor(value) {
  const text = String(value || "").trim().toUpperCase().replace(/\s+/g, " ");
  const map = {
    MONDAY: [0],
    MON: [0],
    TUESDAY: [1],
    TUE: [1],
    WEDNESDAY: [2],
    WED: [2],
    THURSDAY: [3],
    THU: [3],
    FRIDAY: [4],
    FRI: [4],
    SATURDAY: [5],
    SAT: [5],
    SUNDAY: [6],
    SUN: [6],
    "MON - FRI": [0, 1, 2, 3, 4],
    "MON-FRI": [0, 1, 2, 3, 4],
    "MONDAY - FRIDAY": [0, 1, 2, 3, 4],
    "MONDAY-FRIDAY": [0, 1, 2, 3, 4],
    WEEKDAY: [0, 1, 2, 3, 4],
    WEEKDAYS: [0, 1, 2, 3, 4],
    "PART TIME": [0, 1, 2, 3, 4],
  };
  return map[text] || [];
}

function cleanTimeValue(value) {
  const text = String(value || "").trim();
  if (!text || text === "-") return "";
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return text;
  return `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`;
}

function parseTime(value) {
  if (value === undefined || value === null || value === "") return 0;
  if (typeof value === "number") return value;
  const text = String(value).trim();
  const match = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return 0;
  let hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  const meridiem = match[3] ? match[3].toLowerCase() : "";
  if (meridiem === "pm" && hours < 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

function formatTime(minutes) {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = String(normalized % 60).padStart(2, "0");
  return `${String(hours).padStart(2, "0")}:${mins}`;
}

function shiftDuration(row) {
  const start = parseTime(row.start);
  const end = parseTime(row.end);
  if (!start && !end) return 8;
  const raw = end > start ? end - start : end + 1440 - start;
  return Math.max(1, raw / 60);
}

function schedulingHours(row) {
  return row.isStandby ? CONSTRAINT_POLICY.standbyWeeklyHours : shiftDuration(row);
}

function gapWindowMinutes(row) {
  return row.isStandby ? CONSTRAINT_POLICY.standbyGapHours * 60 : shiftDuration(row) * 60;
}

function dateToEpochDay(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return 0;
  return Math.floor(date.getTime() / 86400000);
}

function weekKey(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "unscheduled";
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

function employmentType(row) {
  const raw = String(keyLookup(row, ["employment_type", "employee_type", "type", "status", "ft_pt"], "FT")).trim().toUpperCase();
  return raw.startsWith("P") ? "PT" : "FT";
}

function normalizeShifts(rows) {
  return toArray(rows)
    .filter((row) => row && typeof row === "object")
    .map((row, index) => {
      const id = String(keyLookup(row, ["shift_id", "schedule_id", "run_name", "run name", "route_name", "route name", "route", "id", "name"], `SHIFT-${index + 1}`));
      const type = String(keyLookup(row, ["run_type", "shift_type", "kind", "category", "standby"], "regular")).trim().toLowerCase();
      const isStandby = type.includes("standby") || type.includes("on_call") || asBoolean(keyLookup(row, ["is_standby", "standby", "on_call"], false));
      const date = String(keyLookup(row, ["date", "day", "service_date"], ""));
      return {
        id,
        date,
        start: cleanTimeValue(keyLookup(row, ["start", "start_time", "clock-in", "clock_in", "clock in", "begin"], "08:00")),
        end: cleanTimeValue(keyLookup(row, ["end", "end_time", "clock-out", "clock_out", "clock out", "finish"], "16:00")),
        role: String(keyLookup(row, ["role", "skill", "job", "position"], "driver")).toLowerCase(),
        location: String(keyLookup(row, ["location", "site", "area", "route"], "base")),
        demand: Math.max(1, asNumber(keyLookup(row, ["demand", "required", "count", "slots"], 1), 1)),
        runType: isStandby ? "standby" : "regular",
        isStandby,
        risk: Math.min(5, Math.max(1, asNumber(keyLookup(row, ["risk", "risk_score", "priority"], 3), 3))),
        week: weekKey(date),
        pullOut: cleanTimeValue(keyLookup(row, ["pull_out", "pull-out", "pull out"], "")),
        lunchOut: cleanTimeValue(keyLookup(row, ["lunch_out", "lunch-out", "lunch out"], "")),
        lunchIn: cleanTimeValue(keyLookup(row, ["lunch_in", "lunch-in", "lunch in"], "")),
        schedule: String(keyLookup(row, ["schedule"], "")),
        sourceDay: String(keyLookup(row, ["source_day", "day_of_week", "day of week"], "")),
      };
    });
}

function normalizePeople(rows) {
  return toArray(rows)
    .filter((row) => row && typeof row === "object")
    .filter((row) => {
      const hasVehicleShape = keyLookup(row, ["capacity", "start_lat", "start_lng"], "") !== "";
      const hasPersonShape = keyLookup(row, ["name", "skills", "max_hours", "person_id", "employee_id"], "") !== "";
      return hasPersonShape && !hasVehicleShape;
    })
    .map((row, index) => ({
      id: String(keyLookup(row, ["person_id", "employee_id", "staff_id", "id"], `PERSON-${index + 1}`)),
      name: String(keyLookup(row, ["name", "person", "employee"], keyLookup(row, ["id"], `Person ${index + 1}`))),
      skills: asList(keyLookup(row, ["skills", "roles", "skill"], "general")).map((skill) => skill.toLowerCase()),
      employmentType: employmentType(row),
      maxHours: Math.min(
        employmentType(row) === "PT" ? CONSTRAINT_POLICY.ptHardCapHours : CONSTRAINT_POLICY.ftHardCapHours,
        Math.max(1, asNumber(keyLookup(row, ["max_hours", "maxhours", "weekly_hours", "hours"], employmentType(row) === "PT" ? CONSTRAINT_POLICY.ptHardCapHours : CONSTRAINT_POLICY.ftHardCapHours), employmentType(row) === "PT" ? CONSTRAINT_POLICY.ptHardCapHours : CONSTRAINT_POLICY.ftHardCapHours)),
      ),
      weeklyGuarantee: Math.max(0, asNumber(keyLookup(row, ["weekly_guarantee", "guarantee", "min_hours"], employmentType(row) === "FT" ? 40 : 0), employmentType(row) === "FT" ? 40 : 0)),
      unavailable: asList(keyLookup(row, ["unavailable", "blackout", "time_off"], "")),
    }));
}

function positiveNumber(el, fallback, max = 100000) {
  const parsed = Number(el ? el.value : fallback);
  return Math.max(0, Math.min(max, Number.isFinite(parsed) ? parsed : fallback));
}

function candidateBidCount() {
  const shifts = state.normalized.shifts || [];
  if (!shifts.length) return 1;
  const byDate = new Map();
  const byWeek = new Map();
  shifts.forEach((shift) => {
    const demand = Math.max(1, Math.floor(Number(shift.demand || 1)));
    const hours = schedulingHours(shift) * demand;
    byDate.set(shift.date, (byDate.get(shift.date) || 0) + demand);
    byWeek.set(shift.week, (byWeek.get(shift.week) || 0) + hours);
  });
  const maxDailyRuns = Math.max(1, ...byDate.values());
  const maxWeeklyHours = Math.max(1, ...byWeek.values());
  const minimumByHours = Math.ceil(maxWeeklyHours / CONSTRAINT_POLICY.ftHardCapHours);
  const buffer = Math.max(20, Math.ceil(maxDailyRuns * 0.25));
  return Math.max(1, Math.min(300, Math.max(maxDailyRuns, minimumByHours) + buffer));
}

function bidSettings() {
  const candidateCount = candidateBidCount();
  return {
    ftCount: candidateCount,
    ptCount: 0,
    ftRate: positiveNumber(els.fullTimeRate, state.fullTimeRate, 10000),
    ptRate: positiveNumber(els.partTimeRate, state.partTimeRate, 10000),
  };
}

function applyBidSettingsToInputs(settings = bidSettings()) {
  state.fullTimeDriverCount = settings.ftCount;
  state.partTimeDriverCount = settings.ptCount;
  state.fullTimeRate = settings.ftRate;
  state.partTimeRate = settings.ptRate;
  if (els.fullTimeRate) els.fullTimeRate.value = settings.ftRate;
  if (els.partTimeRate) els.partTimeRate.value = settings.ptRate;
}

function generateBidPeople(settings = bidSettings()) {
  const people = [];
  for (let index = 0; index < settings.ftCount; index += 1) {
    people.push({
      id: `BID-${people.length + 1}`,
      name: `Bid ${people.length + 1}`,
      skills: ["driver", "general"],
      employmentType: "AUTO",
      fullTimeRate: settings.ftRate,
      partTimeRate: settings.ptRate,
      hourlyRate: settings.ftRate,
      maxHours: CONSTRAINT_POLICY.ftHardCapHours,
      weeklyGuarantee: 0,
      unavailable: [],
    });
  }
  return people;
}

function normalizeStops(rows) {
  return toArray(rows)
    .filter((row) => row && typeof row === "object")
    .filter((row) => keyLookup(row, ["lat", "latitude"], "") !== "" && keyLookup(row, ["lng", "lon", "longitude"], "") !== "")
    .map((row, index) => ({
      id: String(keyLookup(row, ["stop_id", "route_id", "id"], `STOP-${index + 1}`)),
      name: String(keyLookup(row, ["name", "customer", "site"], keyLookup(row, ["id"], `Stop ${index + 1}`))),
      lat: asNumber(keyLookup(row, ["lat", "latitude"], 0), 0),
      lng: asNumber(keyLookup(row, ["lng", "lon", "longitude"], 0), 0),
      demand: Math.max(0, asNumber(keyLookup(row, ["demand", "load", "quantity"], 1), 1)),
      serviceMinutes: Math.max(0, asNumber(keyLookup(row, ["service_minutes", "service", "duration"], 10), 10)),
      windowStart: String(keyLookup(row, ["window_start", "ready", "start"], "08:00")),
      windowEnd: String(keyLookup(row, ["window_end", "due", "end"], "17:00")),
    }));
}

function normalizeVehicles(rows) {
  const vehicles = toArray(rows)
    .filter((row) => row && typeof row === "object")
    .filter((row) => keyLookup(row, ["capacity", "vehicle_id"], "") !== "")
    .map((row, index) => {
      const startLat = asNumber(keyLookup(row, ["start_lat", "depot_lat", "lat"], 0), 0);
      const startLng = asNumber(keyLookup(row, ["start_lng", "depot_lng", "lng", "lon"], 0), 0);
      return {
        id: String(keyLookup(row, ["vehicle_id", "id"], `VEHICLE-${index + 1}`)),
        capacity: Math.max(1, asNumber(keyLookup(row, ["capacity", "cap"], 999), 999)),
        startLat,
        startLng,
        endLat: asNumber(keyLookup(row, ["end_lat", "return_lat"], startLat), startLat),
        endLng: asNumber(keyLookup(row, ["end_lng", "return_lng"], startLng), startLng),
      };
    });

  if (vehicles.length) return vehicles;
  if (!state.normalized.stops.length) return [];
  const firstStop = state.normalized.stops[0] || { lat: 0, lng: 0 };
  return [{ id: "VEHICLE-1", capacity: 999, startLat: firstStop.lat, startLng: firstStop.lng, endLat: firstStop.lat, endLng: firstStop.lng }];
}

function parseCsvMatrix(text) {
  const rows = [];
  let current = "";
  let row = [];
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      row.push(current);
      current = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(current);
      if (row.some((cell) => String(cell).trim() !== "")) rows.push(row);
      row = [];
      current = "";
    } else {
      current += char;
    }
  }
  row.push(current);
  if (row.some((cell) => String(cell).trim() !== "")) rows.push(row);
  return rows;
}

function parseCsv(text) {
  const rows = parseCsvMatrix(text);
  if (!rows.length) return [];
  const headers = rows.shift().map((cell) => String(cell).trim());
  return rows.map((cells) =>
    headers.reduce((record, header, index) => {
      record[header] = cells[index] === undefined ? "" : String(cells[index]).trim();
      return record;
    }, {}),
  );
}

function parseRunCutText(text) {
  const matrix = parseCsvMatrix(text);
  if (matrix.length < 2) return [];
  const header = matrix[0].map((cell) => String(cell || "").trim().toLowerCase());
  const blocks = header.reduce((acc, cell, index) => {
    if (["run name", "run_name", "route", "route name", "route_name"].includes(cell)) acc.push(index);
    return acc;
  }, []);
  if (!blocks.length) return [];

  const shifts = [];
  matrix.slice(1).forEach((cells) => {
    blocks.forEach((start) => {
      const runName = String(cells[start] || "").trim();
      const dayLabel = String(cells[start + 1] || "").trim();
      const clockIn = cleanTimeValue(cells[start + 2]);
      const pullOut = cleanTimeValue(cells[start + 3]);
      const lunchOut = cleanTimeValue(cells[start + 4]);
      const lunchIn = cleanTimeValue(cells[start + 5]);
      const clockOut = cleanTimeValue(cells[start + 6]);
      const totalHours = String(cells[start + 8] || "").trim();
      const schedule = String(cells[start + 9] || "").trim();
      if (!runName || !dayLabel || !clockIn || !clockOut) return;
      const offsets = dayOffsetsFor(dayLabel);
      if (!offsets.length) return;
      offsets.forEach((offset) => {
        const date = addDays(DEFAULT_PLANNING_WEEK_START, offset);
        const dayName = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][offset] || `D${offset + 1}`;
        const isStandby = /standby|stby|on.?call|\bsb\b/i.test(`${runName} ${dayLabel} ${schedule}`);
        shifts.push({
          id: `${runName}-${dayName}`,
          date,
          start: clockIn,
          end: clockOut,
          role: "driver",
          location: runName,
          demand: 1,
          run_type: isStandby ? "standby" : "regular",
          risk: 3,
          source_day: dayLabel,
          total_hours_decimal: totalHours,
          pull_out: pullOut,
          lunch_out: lunchOut,
          lunch_in: lunchIn,
          schedule,
        });
      });
    });
  });
  return shifts;
}

function isRunLikeRow(row) {
  if (!row || typeof row !== "object") return false;
  const keys = Object.keys(row).map((key) => key.trim().toLowerCase());
  const hasId = keys.some((key) => ["id", "name", "run name", "run_name", "route", "route name", "route_name"].includes(key));
  const hasStart = keys.some((key) => ["start", "start_time", "clock-in", "clock_in", "clock in"].includes(key));
  const hasEnd = keys.some((key) => ["end", "end_time", "clock-out", "clock_out", "clock out"].includes(key));
  return hasId && hasStart && hasEnd;
}

function expandRunRows(rows) {
  return toArray(rows)
    .filter(isRunLikeRow)
    .flatMap((row, index) => {
      const explicitDate = String(keyLookup(row, ["date", "service_date"], "")).trim();
      const dayLabel = String(keyLookup(row, ["day_of_week", "day of week", "service_day", "day"], "")).trim();
      const offsets = explicitDate ? [null] : dayOffsetsFor(dayLabel);
      const selectedOffsets = offsets.length ? offsets : [null];
      return selectedOffsets.map((offset) => {
        const date = explicitDate || addDays(DEFAULT_PLANNING_WEEK_START, offset || 0);
        const runName = String(keyLookup(row, ["run_name", "run name", "route_name", "route name", "route", "id", "name"], `RUN-${index + 1}`));
        const suffix = offset === null ? "" : `-${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][offset]}`;
        return {
          id: `${runName}${suffix}`,
          date,
          start: cleanTimeValue(keyLookup(row, ["start", "start_time", "clock-in", "clock_in", "clock in"], "08:00")),
          end: cleanTimeValue(keyLookup(row, ["end", "end_time", "clock-out", "clock_out", "clock out"], "16:00")),
          role: String(keyLookup(row, ["role", "skill", "job", "position"], "driver")).toLowerCase(),
          location: String(keyLookup(row, ["location", "site", "area", "route"], runName)),
          demand: Math.max(1, asNumber(keyLookup(row, ["demand", "required", "count", "slots"], 1), 1)),
          run_type: String(keyLookup(row, ["run_type", "shift_type", "kind", "category"], "regular")),
          risk: Math.min(5, Math.max(1, asNumber(keyLookup(row, ["risk", "risk_score", "priority"], 3), 3))),
        };
      });
    });
}

function parseInput(text, name = "") {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (name.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed.shifts) || Array.isArray(parsed.people) || Array.isArray(parsed.stops)) return parsed;
    return Object.values(parsed).find(Array.isArray) || [];
  }
  return parseCsv(trimmed);
}

async function handleUpload(event, bucket, labelEl) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const text = await file.text();
  try {
    const parsed = parseInput(text, file.name.toLowerCase());
    if (bucket === "routes") {
      const runRows = parseRunCutText(text);
      const parsedRows = Array.isArray(parsed) ? parsed : [...(parsed.routes || []), ...(parsed.shifts || [])];
      const expandedRuns = runRows.length ? runRows : expandRunRows(parsedRows);
      if (!expandedRuns.length) {
        labelEl.textContent = `${file.name} - 0 runs`;
        state.result = null;
        render();
        toast("Route upload needs run columns like Run Name, Day of Week, Clock-In, and Clock-Out.");
        return;
      }
      state.uploads.shifts = expandedRuns;
      state.uploads.routes = [];
      normalizeAll();
      labelEl.textContent = `${file.name} - ${state.normalized.shifts.length} runs`;
      state.mode = "scheduling";
      updateModeButtons();
      state.result = null;
      render();
      toast("Loaded route runs for bid optimization.");
      return;
    }
    if (parsed && !Array.isArray(parsed)) {
      if (parsed.uploads) {
        state.uploads.shifts = parsed.uploads.shifts || [];
        state.uploads.resources = parsed.uploads.resources || [];
        state.uploads.routes = [];
        applyBidSettingsToInputs({
          ftCount: state.fullTimeDriverCount,
          ptCount: 0,
          ftRate: parsed.fullTimeRate ?? state.fullTimeRate,
          ptRate: parsed.partTimeRate ?? state.partTimeRate,
        });
        state.mode = "scheduling";
        updateModeButtons();
      } else {
        state.uploads.shifts = parsed.shifts || state.uploads.shifts;
        state.uploads.resources = [];
        state.uploads.routes = [];
      }
    } else {
      state.uploads[bucket] = parsed;
    }
    normalizeAll();

    if (bucket === "shifts") {
      labelEl.textContent = `${file.name} - ${state.normalized.shifts.length} shifts`;
      if (state.normalized.shifts.length) {
        state.mode = "scheduling";
        updateModeButtons();
      }
    } else {
      labelEl.textContent = `${file.name} - ${Array.isArray(parsed) ? parsed.length : "project"} rows`;
    }
    state.result = null;
    render();
    if (bucket === "shifts" && !state.normalized.shifts.length) {
      toast("Shift upload found 0 shifts. Include id, date, start, and end columns.");
    } else {
      toast(`Loaded ${file.name}`);
    }
  } catch (error) {
    toast(`Could not parse ${file.name}: ${error.message}`);
  }
}

function normalizeAll() {
  state.normalized.shifts = normalizeShifts(state.uploads.shifts);
  const settings = bidSettings();
  applyBidSettingsToInputs(settings);
  state.normalized.people = generateBidPeople(settings);
  state.normalized.stops = [];
  state.normalized.vehicles = [];
}

function currentRows() {
  return state.normalized.shifts.map((shift) => ({
    id: shift.id,
    date: shift.date,
    start: shift.start,
    end: shift.end,
    role: shift.role,
    run: shift.runType,
    risk: shift.risk,
    location: shift.location,
    demand: shift.demand,
  }));
}

function validationChecks() {
  const checks = [];
  const { shifts, people } = state.normalized;
  if (shifts.length) checks.push({ level: "good", text: `${shifts.length} shift rows normalized.` });
  if (people.length) checks.push({ level: "good", text: `${people.length} candidate bids are available; the optimizer will use the fewest needed.` });

  const roles = new Set(shifts.map((shift) => shift.role));
  const skillSet = new Set(people.flatMap((person) => person.skills));
  const missingRoles = [...roles].filter((role) => !skillSet.has(role));
  const standbyCount = shifts.filter((shift) => shift.isStandby).reduce((sum, shift) => sum + shift.demand, 0);
  if (shifts.length && !people.length) checks.push({ level: "bad", text: "At least 1 candidate bid is required." });
  if (missingRoles.length) checks.push({ level: "warn", text: `No bids have skills for: ${missingRoles.join(", ")}.` });
  if (people.length) checks.push({ level: "good", text: `Bid caps active: FT over 40h becomes OT, PT capped at 30h.` });
  if (standbyCount) checks.push({ level: "good", text: `${standbyCount} standby slot${standbyCount === 1 ? "" : "s"} count as 8h weekly and 12h for rest gaps.` });
  if (shifts.some((shift) => shift.risk === 5)) checks.push({ level: "good", text: "Risk 5 runs are treated as hard coverage." });
  if (!shifts.length) checks.push({ level: "warn", text: "Load sample data or upload CSV/JSON run rows." });
  return checks;
}

function setTab(tabName) {
  document.querySelectorAll(".tab").forEach((tab) => {
    const active = tab.dataset.tab === tabName;
    tab.classList.toggle("active", active);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `${tabName}Panel`);
  });
}

function renderSummary() {
  const totalHours = state.normalized.shifts.reduce((sum, shift) => sum + schedulingHours(shift) * shift.demand, 0);
  // Approximate OT: assume the schedule is covered by the minimum number of FT bids
  // running up to the FT hard cap. Anything above 40h/bid is overtime.
  const minFtBids = totalHours > 0 ? Math.ceil(totalHours / CONSTRAINT_POLICY.ftHardCapHours) : 0;
  const otHours = Math.max(0, totalHours - minFtBids * CONSTRAINT_POLICY.ftRegularHours);
  const regularHours = Math.max(0, totalHours - otHours);
  const ftRate = Number(state.fullTimeRate) || 0;
  const approxCost = regularHours * ftRate + otHours * ftRate * CONSTRAINT_POLICY.otMultiplier;
  const metrics = [
    ["Runs", state.normalized.shifts.length],
    ["Candidate Bids", `${state.normalized.people.length}`],
    ["OT Hours", `~${Math.round(otHours)}h`],
    ["Hours", `${Math.round(totalHours)}h`],
    ["Approx Cost", money(approxCost)],
  ];
  els.summaryStrip.innerHTML = metrics
    .map(([label, value]) => `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`)
    .join("");
}

function renderTable(table, rows) {
  const head = table.querySelector("thead");
  const body = table.querySelector("tbody");
  if (!rows.length) {
    head.innerHTML = "";
    body.innerHTML = `<tr><td>No rows</td></tr>`;
    return;
  }
  const columns = Object.keys(rows[0]).slice(0, 12);
  head.innerHTML = `<tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr>`;
  body.innerHTML = rows
    .slice(0, 120)
    .map((row) => `<tr>${columns.map((column) => `<td>${escapeHtml(formatCell(row[column]))}</td>`).join("")}</tr>`)
    .join("");
}

function formatCell(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return value ?? "";
}

function renderChecks() {
  const checks = validationChecks();
  els.checkList.innerHTML = checks.map((check) => `<li class="${check.level}">${escapeHtml(check.text)}</li>`).join("");
  const hasBad = checks.some((check) => check.level === "bad");
  const hasWarn = checks.some((check) => check.level === "warn");
  els.validationPill.className = `status-pill ${hasBad || hasWarn ? "warn" : "good"}`;
  els.validationPill.textContent = hasBad ? "Blocked" : hasWarn ? "Review" : "Ready";
}

function renderScheduleMap() {
  const shifts = state.normalized.shifts;
  if (!shifts.length) {
    els.scheduleMap.innerHTML = `<div class="heatmap-cell heatmap-label">No shifts</div>`;
    return;
  }
  const dates = [...new Set(shifts.map((shift) => shift.date || "unscheduled"))].slice(0, 8);
  const roles = [...new Set(shifts.map((shift) => shift.role || "general"))].slice(0, 8);
  const lookup = new Map();
  shifts.forEach((shift) => {
    const key = `${shift.role || "general"}|${shift.date || "unscheduled"}`;
    lookup.set(key, (lookup.get(key) || 0) + shift.demand);
  });
  els.scheduleMap.style.gridTemplateColumns = `120px repeat(${Math.max(1, dates.length)}, minmax(38px, 1fr))`;
  const cells = [`<div class="heatmap-cell heatmap-label"></div>`, ...dates.map((date) => `<div class="heatmap-cell">${escapeHtml(shortDate(date))}</div>`)];
  roles.forEach((role) => {
    cells.push(`<div class="heatmap-cell heatmap-label">${escapeHtml(role)}</div>`);
    dates.forEach((date) => {
      const count = lookup.get(`${role}|${date}`) || 0;
      const fill = Math.min(4, count);
      cells.push(`<div class="heatmap-cell fill-${fill}">${count || ""}</div>`);
    });
  });
  els.scheduleMap.innerHTML = cells.join("");
}

function renderRouteMap() {
  const canvas = els.routeCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(320, Math.round(rect.width * ratio));
  canvas.height = Math.max(240, Math.round(rect.height * ratio));
  ctx.scale(ratio, ratio);
  const width = canvas.width / ratio;
  const height = canvas.height / ratio;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fafdff";
  ctx.fillRect(0, 0, width, height);
  drawGrid(ctx, width, height);

  const stops = state.normalized.stops;
  const vehicles = state.normalized.vehicles;
  if (!stops.length) {
    ctx.fillStyle = "#64706b";
    ctx.font = "700 14px system-ui";
    ctx.fillText("No route stops", 24, 32);
    return;
  }

  const points = [
    ...stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })),
    ...vehicles.flatMap((vehicle) => [
      { lat: vehicle.startLat, lng: vehicle.startLng },
      { lat: vehicle.endLat, lng: vehicle.endLng },
    ]),
  ].filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
  const bounds = points.reduce(
    (acc, point) => ({
      minLat: Math.min(acc.minLat, point.lat),
      maxLat: Math.max(acc.maxLat, point.lat),
      minLng: Math.min(acc.minLng, point.lng),
      maxLng: Math.max(acc.maxLng, point.lng),
    }),
    { minLat: Infinity, maxLat: -Infinity, minLng: Infinity, maxLng: -Infinity },
  );

  const project = (point) => {
    const pad = 34;
    const lngSpan = bounds.maxLng - bounds.minLng || 1;
    const latSpan = bounds.maxLat - bounds.minLat || 1;
    return {
      x: pad + ((point.lng - bounds.minLng) / lngSpan) * (width - pad * 2),
      y: pad + (1 - (point.lat - bounds.minLat) / latSpan) * (height - pad * 2),
    };
  };

  const routes = state.result && state.result.routes ? state.result.routes : [{ vehicleId: "preview", stops }];
  const colors = ["#3867d6", "#2f8f68", "#c78220", "#c94b48"];
  routes.forEach((route, routeIndex) => {
    const color = colors[routeIndex % colors.length];
    const vehicle = vehicles.find((item) => item.id === route.vehicleId) || vehicles[0];
    const routeStops = route.stops || [];
    const path = vehicle ? [vehicle, ...routeStops, { lat: vehicle.endLat, lng: vehicle.endLng }] : routeStops;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    path.forEach((point, index) => {
      const source = point.lat === undefined ? { lat: point.startLat, lng: point.startLng } : point;
      const pos = project(source);
      if (index === 0) ctx.moveTo(pos.x, pos.y);
      else ctx.lineTo(pos.x, pos.y);
    });
    ctx.stroke();
  });

  vehicles.forEach((vehicle) => {
    const pos = project({ lat: vehicle.startLat, lng: vehicle.startLng });
    ctx.fillStyle = "#18201d";
    ctx.fillRect(pos.x - 6, pos.y - 6, 12, 12);
  });

  stops.forEach((stop, index) => {
    const pos = project(stop);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#2f8f68";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#18201d";
    ctx.font = "800 11px system-ui";
    ctx.fillText(String(index + 1), pos.x + 10, pos.y + 4);
  });
}

function drawGrid(ctx, width, height) {
  ctx.strokeStyle = "#e5ece7";
  ctx.lineWidth = 1;
  for (let x = 24; x < width; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 24; y < height; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
}

function renderResults() {
  if (!state.result) {
    els.kpiGrid.innerHTML = [
      ["Coverage", "0%"],
      ["Bids Used", "0"],
      ["Unfilled", "0"],
      ["Hard", "0"],
      ["Cost", "$0"],
      ["MVP FT/PT", "0 FT / 0 PT"],
    ].map(([label, value]) => `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`).join("");
    renderTable(els.resultTable, []);
    renderTable(els.bidSummaryTable, []);
    els.resultStatus.className = "status-pill";
    els.resultStatus.textContent = "No run";
    return;
  }
  const { kpis, assignments, routes } = state.result;
  els.kpiGrid.innerHTML = [
    ["Coverage", `${Math.round(kpis.coverage * 100)}%`],
    ["Bids Used", kpis.usedBids ?? "-"],
    ["Unfilled", kpis.unfilled],
    ["Hard", kpis.hardViolations || 0],
    ["Cost", money(kpis.softCost || 0)],
    ["MVP FT/PT", mvpMixText(kpis, assignments)],
  ].map(([label, value]) => `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`).join("");
  const rows = flattenAssignments(assignments);
  renderTable(els.bidSummaryTable, bidSummaryRows(assignments));
  renderTable(els.resultTable, rows);
  els.resultStatus.className = `status-pill ${kpis.unfilled || kpis.hardViolations ? "warn" : "good"}`;
  els.resultStatus.textContent = kpis.hardViolations ? "Hard review" : kpis.unfilled ? "Partial" : "Solved";
}

function mvpMixText(kpis = {}, assignments = []) {
  if (kpis.mvpMix) return kpis.mvpMix;
  const usedTypes = new Map();
  assignments.forEach((assignment) => {
    const bid = assignment.bid || assignment.assigned_to;
    if (!bid || bid === "UNASSIGNED" || bid === "UNFILLED") return;
    usedTypes.set(bid, assignment.type || bidTypeForName(bid) || "FT");
  });
  const ft = [...usedTypes.values()].filter((type) => type === "FT").length;
  const pt = [...usedTypes.values()].filter((type) => type === "PT").length;
  return `${ft} FT / ${pt} PT`;
}

function renderPython() {
  els.pythonOutput.value = generatePython();
}

function renderOptimizerText() {
  els.optimizerSubhead.textContent = "Ready to build full-coverage bids at the lowest labor cost.";
}

function render() {
  renderSummary();
  renderChecks();
  renderTable(els.inputTable, currentRows());
  renderScheduleMap();
  renderRouteMap();
  renderResults();
  renderPython();
  renderOptimizerText();
}

function optimizeScheduling() {
  const shifts = state.normalized.shifts.flatMap((shift) =>
    Array.from({ length: shift.demand }, (_, index) => ({ ...shift, slot: index + 1, duration: shiftDuration(shift), scheduledHours: schedulingHours(shift) })),
  );
  const people = state.normalized.people.map((person) => ({ ...person, assignedHours: 0, weekHours: new Map(), assignments: [] }));
  const assignments = [];
  let unfilled = 0;

  shifts.sort((a, b) => {
    if (b.risk !== a.risk) return b.risk - a.risk;
    if (a.isStandby !== b.isStandby) return Number(a.isStandby) - Number(b.isStandby);
    return `${a.date}${a.start}${a.role}`.localeCompare(`${b.date}${b.start}${b.role}`);
  });

  shifts.forEach((shift) => {
    const candidates = people
      .filter((person) => {
        return candidateIsFeasible(person, shift);
      })
      .sort((a, b) => {
        const usedBid = Number(a.assignments.length === 0) - Number(b.assignments.length === 0);
        if (usedBid !== 0) return usedBid;
        const cost = candidateSoftCost(a, shift) - candidateSoftCost(b, shift);
        if (cost !== 0) return cost;
        const fairness = projectedWeekHours(a, shift) - projectedWeekHours(b, shift);
        if (fairness !== 0) return fairness;
        return a.assignments.length - b.assignments.length;
      });

    const chosen = candidates[0];
    if (!chosen) {
      unfilled += 1;
      assignments.push({
        shift: shift.id,
        slot: shift.slot,
        date: shift.date,
        time: `${shift.start}-${shift.end}`,
        role: shift.role,
        run: shift.runType,
        risk: shift.risk,
        location: shift.location,
        bid: "UNASSIGNED",
        type: "",
        assigned_to: "UNASSIGNED",
        hours: shift.scheduledHours,
        start: shift.start,
        end: shift.end,
        pull_out: shift.pullOut,
        lunch_out: shift.lunchOut,
        lunch_in: shift.lunchIn,
        schedule: shift.schedule,
        status: shift.risk === 5 ? "HARD VIOLATION" : "SOFT MISS",
      });
      return;
    }
    chosen.assignedHours += shift.scheduledHours;
    chosen.weekHours.set(shift.week, (chosen.weekHours.get(shift.week) || 0) + shift.scheduledHours);
    chosen.assignments.push(shift);
    assignments.push({
      shift: shift.id,
      slot: shift.slot,
      date: shift.date,
      time: `${shift.start}-${shift.end}`,
      role: shift.role,
      run: shift.runType,
      risk: shift.risk,
      location: shift.location,
      bid: chosen.name,
      type: chosen.employmentType,
      assigned_to: chosen.name,
      hours: shift.scheduledHours,
      start: shift.start,
      end: shift.end,
      pull_out: shift.pullOut,
      lunch_out: shift.lunchOut,
      lunch_in: shift.lunchIn,
      schedule: shift.schedule,
      status: "OK",
    });
  });

  shifts.sort((a, b) => `${a.date}${a.start}${a.role}`.localeCompare(`${b.date}${b.start}${b.role}`));
  resolveAutoBidTypes(people);
  assignments.forEach((assignment) => {
    const person = people.find((item) => item.name === assignment.bid || item.name === assignment.assigned_to);
    if (person) assignment.type = person.employmentType;
  });
  const coverage = shifts.length ? (shifts.length - unfilled) / shifts.length : 0;
  const audit = auditSchedule(people, assignments, shifts);
  const usedBids = people.filter((person) => person.assignments.length).length;
  const usedFullTimeBids = people.filter((person) => person.assignments.length && person.employmentType === "FT").length;
  const usedPartTimeBids = people.filter((person) => person.assignments.length && person.employmentType === "PT").length;
  const score = coverage * Number(els.coverageWeight.value) * 100 - audit.softCost * Number(els.fairnessWeight.value) - audit.hardViolations * 1000;
  return {
    assignments,
    routes: [],
    people,
    kpis: {
      coverage,
      unfilled,
      travel: 0,
      score,
      softCost: audit.softCost,
      laborCost: audit.laborCost,
      usedBids,
      usedFullTimeBids,
      usedPartTimeBids,
      mvpMix: `${usedFullTimeBids} FT / ${usedPartTimeBids} PT`,
      availableBids: people.length,
      hardViolations: audit.hardViolations,
    },
  };
}

function resolveAutoBidTypes(people) {
  people.forEach((person) => {
    if (person.employmentType !== "AUTO") return;
    if (!person.assignments.length) {
      person.employmentType = "";
      return;
    }
    const maxWeeklyHours = Math.max(0, ...person.weekHours.values());
    const ftCost = estimatePersonLaborCostForType(person, "FT");
    const ptCost = estimatePersonLaborCostForType(person, "PT") + CONSTRAINT_POLICY.ptBidPenalty;
    const canBePartTime = maxWeeklyHours <= CONSTRAINT_POLICY.ptHardCapHours;
    person.employmentType = canBePartTime && ptCost < ftCost ? "PT" : "FT";
    person.hourlyRate = person.employmentType === "PT" ? state.partTimeRate : state.fullTimeRate;
    person.maxHours = person.employmentType === "PT" ? CONSTRAINT_POLICY.ptHardCapHours : CONSTRAINT_POLICY.ftHardCapHours;
  });
}

function estimatePersonLaborCostForType(person, type) {
  let total = 0;
  person.weekHours.forEach((hours) => {
    const rate = Number(type === "PT" ? state.partTimeRate : state.fullTimeRate);
    if (type === "PT") {
      total += hours * rate;
    } else {
      total += Math.min(hours, CONSTRAINT_POLICY.ftRegularHours) * rate;
      total += Math.max(0, hours - CONSTRAINT_POLICY.ftRegularHours) * rate * CONSTRAINT_POLICY.otMultiplier;
    }
  });
  return total;
}

function overlaps(a, b) {
  if (a.date !== b.date) return false;
  const aStart = parseTime(a.start);
  const aEnd = parseTime(a.end);
  const bStart = parseTime(b.start);
  const bEnd = parseTime(b.end);
  return aStart < bEnd && bStart < aEnd;
}

function candidateIsFeasible(person, shift) {
  const hasSkill = person.skills.includes(shift.role) || person.skills.includes("general");
  const available = !els.respectAvailability.checked || !person.unavailable.includes(shift.date);
  const oneRunPerDay = !person.assignments.some((existing) => existing.date === shift.date);
  const restOk = !person.assignments.some((existing) => restGapViolation(existing, shift));
  const weekHours = projectedWeekHours(person, shift);
  const capOk = weekHours <= person.maxHours;
  const driftOk = weeklyStartDriftHours([...person.assignments, shift], shift.week) <= CONSTRAINT_POLICY.weeklyStartDriftHours;
  const standbyShareOk = ftStandbyShareFeasible(person, shift);
  return hasSkill && available && oneRunPerDay && restOk && capOk && driftOk && standbyShareOk;
}

function projectedWeekHours(person, shift) {
  return (person.weekHours.get(shift.week) || 0) + shift.scheduledHours;
}

function candidateSoftCost(person, shift) {
  const projectedHours = projectedWeekHours(person, shift);
  let cost = 0;
  cost += marginalLaborCost(person, shift);
  if (projectedHours > CONSTRAINT_POLICY.overtimeSoftCapHours) {
    cost += (projectedHours - CONSTRAINT_POLICY.overtimeSoftCapHours) * CONSTRAINT_POLICY.overtimePenaltyPerHour;
  }
  if (person.employmentType === "PT" && projectedHours > CONSTRAINT_POLICY.ptSoftCapHours) {
    cost += (projectedHours - CONSTRAINT_POLICY.ptSoftCapHours) * CONSTRAINT_POLICY.ptOverPenaltyPerHour;
  }
  if (person.employmentType === "PT" && shift.isStandby && projectedHours >= CONSTRAINT_POLICY.ptHardCapHours - CONSTRAINT_POLICY.ptStandbyBufferHours) {
    cost += CONSTRAINT_POLICY.ptStandbyBufferPenalty;
  }
  cost += routeSwitchCost(person.assignments, shift);
  const drift = weeklyStartDriftHours([...person.assignments, shift], shift.week);
  cost += drift * drift * CONSTRAINT_POLICY.startVariancePenalty;
  return cost;
}

function marginalLaborCost(person, shift) {
  const before = person.weekHours.get(shift.week) || 0;
  const after = before + shift.scheduledHours;
  const rate = Number(person.hourlyRate || (person.employmentType === "PT" ? state.partTimeRate : state.fullTimeRate));
  if (person.employmentType === "PT") return shift.scheduledHours * rate;
  const regularBefore = Math.min(before, CONSTRAINT_POLICY.ftRegularHours);
  const regularAfter = Math.min(after, CONSTRAINT_POLICY.ftRegularHours);
  const overtimeBefore = Math.max(0, before - CONSTRAINT_POLICY.ftRegularHours);
  const overtimeAfter = Math.max(0, after - CONSTRAINT_POLICY.ftRegularHours);
  return (regularAfter - regularBefore) * rate + (overtimeAfter - overtimeBefore) * rate * CONSTRAINT_POLICY.otMultiplier;
}

function routeSwitchCost(assignments, shift) {
  const sameWeek = assignments
    .filter((assignment) => assignment.week === shift.week)
    .sort((a, b) => absoluteStartMinutes(a) - absoluteStartMinutes(b));
  const previous = [...sameWeek].reverse().find((assignment) => absoluteStartMinutes(assignment) < absoluteStartMinutes(shift));
  if (!previous || previous.location === shift.location) return 0;
  return CONSTRAINT_POLICY.routeSwitchPenalty;
}

function restGapViolation(left, right) {
  const leftStart = absoluteStartMinutes(left);
  const rightStart = absoluteStartMinutes(right);
  const leftEnd = leftStart + gapWindowMinutes(left);
  const rightEnd = rightStart + gapWindowMinutes(right);
  const required = (left.isStandby || right.isStandby ? CONSTRAINT_POLICY.standbyRestHours : CONSTRAINT_POLICY.regularRestHours) * 60;
  if (leftEnd <= rightStart) return rightStart - leftEnd < required;
  if (rightEnd <= leftStart) return leftStart - rightEnd < required;
  return true;
}

function absoluteStartMinutes(shift) {
  return dateToEpochDay(shift.date) * 1440 + parseTime(shift.start);
}

function weeklyStartDriftHours(assignments, week) {
  const starts = assignments.filter((assignment) => assignment.week === week).map((assignment) => parseTime(assignment.start) / 60);
  if (starts.length < 2) return 0;
  return Math.max(...starts) - Math.min(...starts);
}

function ftStandbyShareFeasible(person, shift) {
  if (!["FT", "AUTO"].includes(person.employmentType) || !shift.isStandby) return true;
  const days = new Map(person.assignments.map((assignment) => [assignment.date, assignment.isStandby]));
  days.set(shift.date, shift.isStandby);
  const totalDays = days.size;
  const standbyDays = [...days.values()].filter(Boolean).length;
  if (totalDays < 3) return true;
  return standbyDays / totalDays <= CONSTRAINT_POLICY.ftStandbyShare;
}

function auditSchedule(people, assignments, shifts) {
  const unfilled = assignments.filter((assignment) => assignment.assigned_to === "UNASSIGNED" || assignment.assigned_to === "UNFILLED");
  let hardViolations = unfilled.length;
  let softCost = 0;
  let laborCost = 0;
  const planningWeeks = [...new Set(shifts.map((shift) => shift.week))];

  people.forEach((person) => {
    planningWeeks.forEach((week) => {
      const weekAssignments = person.assignments.filter((assignment) => assignment.week === week);
      const hours = weekAssignments.reduce((sum, assignment) => sum + assignment.scheduledHours, 0);
      if (hours > person.maxHours) hardViolations += 1;
      if (person.employmentType === "PT" && hours > CONSTRAINT_POLICY.ptSoftCapHours) softCost += (hours - CONSTRAINT_POLICY.ptSoftCapHours) * CONSTRAINT_POLICY.ptOverPenaltyPerHour;
      if (hours > CONSTRAINT_POLICY.overtimeSoftCapHours) softCost += (hours - CONSTRAINT_POLICY.overtimeSoftCapHours) * CONSTRAINT_POLICY.overtimePenaltyPerHour;
      if (person.weeklyGuarantee && hours < person.weeklyGuarantee) softCost += (person.weeklyGuarantee - hours) * CONSTRAINT_POLICY.guaranteePenaltyPerHour;
      const drift = weeklyStartDriftHours(person.assignments, week);
      if (drift > CONSTRAINT_POLICY.weeklyStartDriftHours) hardViolations += 1;
      softCost += consecutiveStartVarianceCost(weekAssignments);
      softCost += routeSwitchCount(weekAssignments) * CONSTRAINT_POLICY.routeSwitchPenalty;
      softCost += isolatedDaysOffCount(weekAssignments) * CONSTRAINT_POLICY.isolatedDayOffPenalty;
    });

    const bidLaborCost = estimateBidLaborCost(person.name, assignments);
    laborCost += bidLaborCost;
    softCost += bidLaborCost;

    for (let left = 0; left < person.assignments.length; left += 1) {
      for (let right = left + 1; right < person.assignments.length; right += 1) {
        if (person.assignments[left].date === person.assignments[right].date) hardViolations += 1;
        if (restGapViolation(person.assignments[left], person.assignments[right])) hardViolations += 1;
      }
    }

    const ftDays = new Map(person.assignments.map((assignment) => [assignment.date, assignment.isStandby]));
    if (person.employmentType === "FT" && ftDays.size) {
      const standbyDays = [...ftDays.values()].filter(Boolean).length;
      if (standbyDays / ftDays.size > CONSTRAINT_POLICY.ftStandbyShare) hardViolations += 1;
    }

    person.assignments.forEach((assignment) => {
      const weekHours = person.weekHours.get(assignment.week) || 0;
      if (person.employmentType === "PT" && assignment.isStandby && weekHours >= CONSTRAINT_POLICY.ptHardCapHours - CONSTRAINT_POLICY.ptStandbyBufferHours) {
        softCost += CONSTRAINT_POLICY.ptStandbyBufferPenalty;
      }
    });
  });

  return { hardViolations, softCost, laborCost };
}

function estimateBidLaborCost(bidName, assignments = []) {
  const person = (state.result?.people || state.normalized.people).find((item) => item.name === bidName);
  if (!person) return 0;
  const byWeek = new Map();
  const assignedType = assignments.find((assignment) => (assignment.bid || assignment.assigned_to) === bidName)?.type;
  assignments
    .filter((assignment) => (assignment.bid || assignment.assigned_to) === bidName)
    .forEach((assignment) => {
      const week = weekKey(assignment.date);
      byWeek.set(week, (byWeek.get(week) || 0) + Number(assignment.hours || 0));
    });
  let total = 0;
  byWeek.forEach((hours) => {
    const type = person.employmentType === "AUTO" ? assignedType || "FT" : person.employmentType || assignedType || "FT";
    const rate = Number(type === "PT" ? person.partTimeRate || state.partTimeRate : person.fullTimeRate || state.fullTimeRate);
    if (type === "PT") {
      total += hours * rate;
    } else {
      total += Math.min(hours, CONSTRAINT_POLICY.ftRegularHours) * rate;
      total += Math.max(0, hours - CONSTRAINT_POLICY.ftRegularHours) * rate * CONSTRAINT_POLICY.otMultiplier;
    }
  });
  return total;
}

function routeSwitchCount(assignments) {
  const byDay = [...assignments].sort((a, b) => absoluteStartMinutes(a) - absoluteStartMinutes(b));
  let switches = 0;
  for (let index = 1; index < byDay.length; index += 1) {
    if (byDay[index].location !== byDay[index - 1].location) switches += 1;
  }
  return switches;
}

function money(value) {
  return `$${Math.round(Number(value || 0)).toLocaleString()}`;
}

function consecutiveStartVarianceCost(assignments) {
  const byDay = [...assignments].sort((a, b) => absoluteStartMinutes(a) - absoluteStartMinutes(b));
  let cost = 0;
  for (let index = 1; index < byDay.length; index += 1) {
    const previous = byDay[index - 1];
    const current = byDay[index];
    if (dateToEpochDay(current.date) - dateToEpochDay(previous.date) === 1) {
      const diff = Math.abs(parseTime(current.start) - parseTime(previous.start)) / 60;
      cost += diff * diff * CONSTRAINT_POLICY.startVariancePenalty;
    }
  }
  return cost;
}

function isolatedDaysOffCount(assignments) {
  const days = new Set(assignments.map((assignment) => dateToEpochDay(assignment.date)));
  let isolated = 0;
  days.forEach((day) => {
    if (days.has(day + 2) && !days.has(day + 1)) isolated += 1;
  });
  return isolated;
}

function optimizeRouting() {
  const stops = state.normalized.stops.map((stop) => ({ ...stop }));
  const vehicles = state.normalized.vehicles.map((vehicle) => ({ ...vehicle, load: 0, stops: [], travel: 0 }));
  const unassigned = [...stops];

  vehicles.forEach((vehicle) => {
    let current = { lat: vehicle.startLat, lng: vehicle.startLng };
    while (unassigned.length) {
      const feasible = unassigned
        .map((stop) => ({ stop, distance: haversine(current, stop) }))
        .filter((item) => !els.respectCapacity.checked || vehicle.load + item.stop.demand <= vehicle.capacity)
        .sort((a, b) => a.distance - b.distance);
      if (!feasible.length) break;
      const next = feasible[0].stop;
      const index = unassigned.findIndex((stop) => stop.id === next.id);
      unassigned.splice(index, 1);
      const leg = haversine(current, next);
      vehicle.travel += leg;
      vehicle.load += next.demand;
      vehicle.stops.push(next);
      current = next;
    }
    vehicle.travel += haversine(current, { lat: vehicle.endLat, lng: vehicle.endLng });
  });

  const routes = vehicles.map((vehicle) => ({
    vehicleId: vehicle.id,
    load: vehicle.load,
    capacity: vehicle.capacity,
    travel: vehicle.travel,
    stops: vehicle.stops,
  }));
  const travel = routes.reduce((sum, route) => sum + route.travel, 0);
  const coverage = stops.length ? (stops.length - unassigned.length) / stops.length : 0;
  const score = coverage * 100 * Number(els.coverageWeight.value) - travel * Number(els.travelWeight.value);
  return {
    assignments: [],
    routes,
    kpis: { coverage, unfilled: unassigned.length, travel, score, softCost: 0, hardViolations: 0 },
  };
}

function optimizeHybrid() {
  const scheduling = optimizeScheduling();
  const routing = optimizeRouting();
  return {
    assignments: scheduling.assignments,
    routes: routing.routes,
    kpis: {
      coverage: (scheduling.kpis.coverage + routing.kpis.coverage) / 2,
      unfilled: scheduling.kpis.unfilled + routing.kpis.unfilled,
      travel: routing.kpis.travel,
      softCost: scheduling.kpis.softCost,
      hardViolations: scheduling.kpis.hardViolations,
      score: scheduling.kpis.score + routing.kpis.score,
    },
  };
}

function haversine(a, b) {
  const radius = 3958.8;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function flattenRoutes(routes = []) {
  return routes.flatMap((route) =>
    route.stops.map((stop, index) => ({
      vehicle: route.vehicleId,
      sequence: index + 1,
      stop: stop.id,
      name: stop.name,
      demand: stop.demand,
      window: `${stop.windowStart}-${stop.windowEnd}`,
      route_load: `${route.load}/${route.capacity}`,
      route_miles: Math.round(route.travel * 10) / 10,
    })),
  );
}

function flattenAssignments(assignments = []) {
  return assignments.map((assignment) => ({
    shift: assignment.shift,
    slot: assignment.slot,
    date: assignment.date,
    time: assignment.time,
    role: assignment.role,
    run: assignment.run,
    risk: assignment.risk,
    location: assignment.location,
    bid: assignment.bid || assignment.assigned_to || "UNASSIGNED",
    type: assignment.type || bidTypeForName(assignment.bid || assignment.assigned_to),
    hours: assignment.hours,
    status: assignment.status,
  }));
}

function bidSummaryRows(assignments = []) {
  const dates = [...new Set(assignments.map((assignment) => assignment.date).filter(Boolean))].sort();
  const bids = [...new Set(
    assignments
      .map((assignment) => assignment.bid || assignment.assigned_to)
      .filter((bid) => bid && bid !== "UNASSIGNED" && bid !== "UNFILLED"),
  )].sort(compareBidNames);
  const byBid = new Map(bids.map((bid) => [bid, { bid, type: bidTypeForName(bid, assignments), hours: 0, cost: 0 }]));
  assignments.forEach((assignment) => {
    const bid = assignment.bid || assignment.assigned_to;
    if (!byBid.has(bid) || bid === "UNASSIGNED") return;
    const row = byBid.get(bid);
    row[dayColumn(assignment.date)] = row[dayColumn(assignment.date)]
      ? `${row[dayColumn(assignment.date)]}; ${assignment.location}`
      : assignment.location;
    row.hours += Number(assignment.hours || 0);
  });
  byBid.forEach((row) => {
    row.cost = money(estimateBidLaborCost(row.bid, assignments));
    row.hours = Math.round(row.hours * 10) / 10;
  });
  const columns = dates.map(dayColumn);
  return [...byBid.values()].map((row) => {
    const ordered = { bid: row.bid, type: row.type };
    columns.forEach((column) => {
      ordered[column] = row[column] || "";
    });
    ordered.hours = row.hours;
    ordered.cost = row.cost;
    return ordered;
  });
}

function dayColumn(date) {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date || "day";
  return parsed.toLocaleDateString(undefined, { weekday: "short" });
}

function compareBidNames(left, right) {
  const leftNumber = Number(String(left).match(/\d+/)?.[0] || 0);
  const rightNumber = Number(String(right).match(/\d+/)?.[0] || 0);
  if (leftNumber !== rightNumber) return leftNumber - rightNumber;
  return String(left).localeCompare(String(right));
}

function bidTypeForName(name, assignments = []) {
  const assignedType = assignments.find((assignment) => (assignment.bid || assignment.assigned_to) === name)?.type;
  const person = (state.result?.people || state.normalized.people).find((item) => item.name === name);
  if (!person) return assignedType || "";
  return person.employmentType === "AUTO" ? assignedType || "" : person.employmentType || assignedType || "";
}

async function runOptimize() {
  if (!prepareOptimizationMode()) return;
  els.runOptimize.disabled = true;
  const originalLabel = els.runOptimize.textContent;
  els.runOptimize.textContent = "Solving...";
  try {
    state.result = await apiOptimize();
    toast("Online OR-Tools solve complete");
  } catch (error) {
    if (error.apiResponded) {
      toast(error.message);
      return;
    }
    state.result = optimizeScheduling();
    toast("API unavailable; preview optimize complete");
  } finally {
    els.runOptimize.disabled = false;
    els.runOptimize.textContent = originalLabel;
  }
  render();
  setTab("results");
}

function prepareOptimizationMode() {
  const { shifts, people } = state.normalized;
  state.mode = "scheduling";
  if (!shifts.length) {
    toast("Upload a Schedules / shifts file or a Routes / runs file.");
    return false;
  }
  if (!people.length) {
    toast("No candidate bids were created from the schedule.");
    return false;
  }
  return true;
}

async function apiOptimize() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch("/api/optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "scheduling",
        fullTimeDriverCount: state.fullTimeDriverCount,
        partTimeDriverCount: state.partTimeDriverCount,
        fullTimeRate: state.fullTimeRate,
        partTimeRate: state.partTimeRate,
        shifts: state.normalized.shifts,
        people: state.normalized.people,
        timeLimitSeconds: 30,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const error = new Error(detail.detail || `Online solver failed with HTTP ${response.status}`);
      error.apiResponded = true;
      throw error;
    }
    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

function generatePython() {
  const project = JSON.stringify(
    {
      mode: state.mode,
      shifts: state.normalized.shifts,
      people: state.normalized.people,
      stops: state.normalized.stops,
      vehicles: state.normalized.vehicles,
    },
    null,
    2,
  );
  const pythonData = `json.loads(${JSON.stringify(project)})`;

  if (state.mode === "routing") {
    return `import json
from ortools.constraint_solver import pywrapcp, routing_enums_pb2
from math import radians, sin, cos, sqrt, atan2

DATA = ${pythonData}

def miles(a, b):
    radius = 3958.8
    lat1, lat2 = radians(a["lat"]), radians(b["lat"])
    dlat = lat2 - lat1
    dlng = radians(b["lng"] - a["lng"])
    h = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlng / 2) ** 2
    return int(radius * 2 * atan2(sqrt(h), sqrt(1 - h)) * 100)

def solve():
    stops = DATA["stops"]
    vehicles = DATA["vehicles"]
    nodes = [{"id": "depot", "lat": vehicles[0]["startLat"], "lng": vehicles[0]["startLng"], "demand": 0}] + stops
    manager = pywrapcp.RoutingIndexManager(len(nodes), len(vehicles), 0)
    routing = pywrapcp.RoutingModel(manager)

    def distance_callback(from_index, to_index):
        return miles(nodes[manager.IndexToNode(from_index)], nodes[manager.IndexToNode(to_index)])

    transit = routing.RegisterTransitCallback(distance_callback)
    routing.SetArcCostEvaluatorOfAllVehicles(transit)

    demands = [node.get("demand", 0) for node in nodes]
    def demand_callback(from_index):
        return demands[manager.IndexToNode(from_index)]

    demand = routing.RegisterUnaryTransitCallback(demand_callback)
    routing.AddDimensionWithVehicleCapacity(
        demand,
        0,
        [vehicle["capacity"] for vehicle in vehicles],
        True,
        "Capacity",
    )

    params = pywrapcp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    params.time_limit.seconds = 20
    solution = routing.SolveWithParameters(params)
    if not solution:
        print("No solution")
        return

    for vehicle_index in range(len(vehicles)):
        index = routing.Start(vehicle_index)
        route = []
        while not routing.IsEnd(index):
            node = manager.IndexToNode(index)
            route.append(nodes[node]["id"])
            index = solution.Value(routing.NextVar(index))
        route.append("depot")
        print(vehicles[vehicle_index]["id"], route)

if __name__ == "__main__":
    solve()
`;
  }

  return `import json
from datetime import datetime, timedelta
from ortools.sat.python import cp_model

DATA = ${pythonData}

POLICY = {
    "regular_rest_hours": 10,
    "standby_rest_hours": 12,
    "pt_hard_cap": 30,
    "ft_hard_cap": 60,
    "ft_standby_share_percent": 33,
    "standby_weekly_hours": 8,
    "standby_gap_hours": 12,
    "weekly_start_drift_hours": 6,
    "ot_soft_cap": 40,
    "pt_soft_cap": 28,
    "pt_standby_buffer_hours": 10,
    "risk_penalty": {1: 100, 2: 400, 3: 800, 4: 2000, 5: 100000},
}

def minutes(value):
    hours, mins = str(value).split(":")
    return int(hours) * 60 + int(mins)

def date_obj(value):
    return datetime.strptime(value, "%Y-%m-%d").date()

def epoch_day(value):
    return date_obj(value).toordinal()

def week_key(value):
    day = date_obj(value)
    return (day - timedelta(days=day.weekday())).isoformat()

def duration_hours(shift):
    if shift.get("isStandby"):
        return POLICY["standby_weekly_hours"]
    start = minutes(shift["start"])
    end = minutes(shift["end"])
    raw = end - start if end > start else end + 1440 - start
    return max(1, round(raw / 60))

def gap_minutes(shift):
    if shift.get("isStandby"):
        return POLICY["standby_gap_hours"] * 60
    return duration_hours(shift) * 60

def absolute_start(shift):
    return epoch_day(shift["date"]) * 1440 + minutes(shift["start"])

def rest_conflict(a, b):
    left_start = absolute_start(a)
    right_start = absolute_start(b)
    left_end = left_start + gap_minutes(a)
    right_end = right_start + gap_minutes(b)
    required = (POLICY["standby_rest_hours"] if a.get("isStandby") or b.get("isStandby") else POLICY["regular_rest_hours"]) * 60
    if left_end <= right_start:
        return right_start - left_end < required
    if right_end <= left_start:
        return left_start - right_end < required
    return True

def pair_and(model, left, right, name):
    both = model.NewBoolVar(name)
    model.Add(both <= left)
    model.Add(both <= right)
    model.Add(both >= left + right - 1)
    return both

def solve():
    model = cp_model.CpModel()
    shifts = []
    for shift in DATA["shifts"]:
        for slot in range(int(shift.get("demand", 1))):
            expanded = dict(shift)
            expanded["slot"] = slot + 1
            expanded["week"] = shift.get("week") or week_key(shift["date"])
            expanded["scheduledHours"] = duration_hours(expanded)
            shifts.append(expanded)

    people = DATA["people"]
    weeks = sorted({shift["week"] for shift in shifts})
    dates = sorted({shift["date"] for shift in shifts})
    objective = []
    constant_cost = 0
    x = {}

    for s, shift in enumerate(shifts):
        for p, person in enumerate(people):
            has_skill = shift["role"] in person.get("skills", []) or "general" in person.get("skills", [])
            available = shift["date"] not in person.get("unavailable", [])
            if has_skill and available:
                x[(s, p)] = model.NewBoolVar(f"assign_s{s}_p{p}")

    for s, shift in enumerate(shifts):
        eligible = [x[(s, p)] for p in range(len(people)) if (s, p) in x]
        if int(shift.get("risk", 3)) >= 5:
            model.Add(sum(eligible) == 1)
        else:
            miss = model.NewBoolVar(f"unfilled_s{s}")
            model.Add(sum(eligible) + miss == 1)
            objective.append(miss * POLICY["risk_penalty"].get(int(shift.get("risk", 3)), 800))

    for p, person in enumerate(people):
        person_type = person.get("employmentType", "FT")
        hard_cap = min(int(person.get("maxHours", POLICY["pt_hard_cap"] if person_type == "PT" else POLICY["ft_hard_cap"])), POLICY["pt_hard_cap"] if person_type == "PT" else POLICY["ft_hard_cap"])

        for date in dates:
            same_day = [x[(s, p)] for s, shift in enumerate(shifts) if shift["date"] == date and (s, p) in x]
            if same_day:
                model.Add(sum(same_day) <= 1)

        for left in range(len(shifts)):
            for right in range(left + 1, len(shifts)):
                if (left, p) not in x or (right, p) not in x:
                    continue
                same_week = shifts[left]["week"] == shifts[right]["week"]
                start_drift = abs(minutes(shifts[left]["start"]) - minutes(shifts[right]["start"])) > POLICY["weekly_start_drift_hours"] * 60
                if rest_conflict(shifts[left], shifts[right]) or (same_week and start_drift):
                    model.Add(x[(left, p)] + x[(right, p)] <= 1)

        day_used = {}
        standby_day = {}
        for date in dates:
            day_vars = [x[(s, p)] for s, shift in enumerate(shifts) if shift["date"] == date and (s, p) in x]
            standby_vars = [x[(s, p)] for s, shift in enumerate(shifts) if shift["date"] == date and shift.get("isStandby") and (s, p) in x]
            used = model.NewBoolVar(f"used_p{p}_{date}")
            standby = model.NewBoolVar(f"standby_p{p}_{date}")
            if day_vars:
                model.Add(used == sum(day_vars))
            else:
                model.Add(used == 0)
            if standby_vars:
                model.Add(standby == sum(standby_vars))
            else:
                model.Add(standby == 0)
            day_used[date] = used
            standby_day[date] = standby

        if person_type == "FT":
            model.Add(sum(standby_day.values()) * 100 <= sum(day_used.values()) * POLICY["ft_standby_share_percent"])

        for week in weeks:
            week_terms = [(s, shift, x[(s, p)]) for s, shift in enumerate(shifts) if shift["week"] == week and (s, p) in x]
            week_hours = sum(var * int(shift["scheduledHours"]) for s, shift, var in week_terms)
            model.Add(week_hours <= hard_cap)

            over40 = model.NewIntVar(0, hard_cap, f"over40_p{p}_{week}")
            model.AddMaxEquality(over40, [week_hours - POLICY["ot_soft_cap"], 0])
            objective.append(over40 * 50)

            if person_type == "PT":
                over_pt = model.NewIntVar(0, hard_cap, f"over_pt_p{p}_{week}")
                model.AddMaxEquality(over_pt, [week_hours - POLICY["pt_soft_cap"], 0])
                objective.append(over_pt * 10)
                standby_buffer = model.NewIntVar(0, hard_cap, f"pt_standby_buffer_p{p}_{week}")
                model.AddMaxEquality(standby_buffer, [week_hours - (POLICY["pt_hard_cap"] - POLICY["pt_standby_buffer_hours"]), 0])
                objective.append(standby_buffer * 10)

            guarantee = int(person.get("weeklyGuarantee", 0))
            if guarantee:
                short = model.NewIntVar(0, guarantee, f"short_p{p}_{week}")
                model.AddMaxEquality(short, [guarantee - week_hours, 0])
                objective.append(short * 80)

            week_dates = [date for date in dates if week_key(date) == week]
            for index, date in enumerate(week_dates):
                if index == 0 or index == len(week_dates) - 1:
                    continue
                left = day_used[week_dates[index - 1]]
                mid = day_used[date]
                right = day_used[week_dates[index + 1]]
                isolated = model.NewBoolVar(f"isolated_off_p{p}_{date}")
                model.Add(isolated <= left)
                model.Add(isolated <= right)
                model.Add(isolated <= 1 - mid)
                model.Add(isolated >= left + right - mid - 1)
                objective.append(isolated * 15)

        for left in range(len(shifts)):
            for right in range(left + 1, len(shifts)):
                if (left, p) not in x or (right, p) not in x:
                    continue
                if epoch_day(shifts[right]["date"]) - epoch_day(shifts[left]["date"]) == 1:
                    diff = abs(minutes(shifts[right]["start"]) - minutes(shifts[left]["start"])) / 60
                    penalty = round((diff ** 2) * 0.24 * 100)
                    if penalty:
                        both = pair_and(model, x[(left, p)], x[(right, p)], f"start_var_p{p}_{left}_{right}")
                        objective.append(both * penalty)

    model.Minimize(sum(objective) + constant_cost)
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 30
    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        print("No solution")
        return

    for s, shift in enumerate(shifts):
        assigned = "UNFILLED"
        for p, person in enumerate(people):
            if (s, p) in x and solver.Value(x[(s, p)]):
                assigned = person["name"]
        print(shift["id"], shift["date"], shift["role"], shift["runType"], "risk", shift["risk"], assigned)

if __name__ == "__main__":
    solve()
`;
}

function download(filename, text, type = "text/plain") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function downloadProject() {
  const payload = {
    mode: "scheduling",
    fullTimeDriverCount: state.fullTimeDriverCount,
    partTimeDriverCount: state.partTimeDriverCount,
    fullTimeRate: state.fullTimeRate,
    partTimeRate: state.partTimeRate,
    uploads: state.uploads,
    normalized: state.normalized,
    result: state.result,
  };
  download("schedule-optimization-project.json", JSON.stringify(payload, null, 2), "application/json");
}

function downloadResults() {
  const rows = state.result ? flattenAssignments(state.result.assignments) : [];
  if (!rows.length) {
    toast("No results to export");
    return;
  }
  download("schedule-bids.xls", generateBidWorkbookHtml(state.result.assignments), "application/vnd.ms-excel");
}

function csvEscape(value) {
  const text = String(formatCell(value));
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

function generateBidWorkbookHtml(assignments = []) {
  const bidRows = bidSummaryRows(assignments);
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const assignmentsByBidDay = new Map();
  assignments.forEach((assignment) => {
    const bid = assignment.bid || assignment.assigned_to || "UNASSIGNED";
    if (bid === "UNASSIGNED" || bid === "UNFILLED") return;
    const day = fullDayName(assignment.date);
    assignmentsByBidDay.set(`${bid}|${day}`, assignment);
  });

  const kpis = state.result ? state.result.kpis : {};
  const blocks = bidRows
    .map((bid, index) => {
      const dayRows = dayNames
        .map((day) => {
          const assignment = assignmentsByBidDay.get(`${bid.bid}|${day}`);
          if (!assignment) {
            return `<tr><td>${day}</td><td class="off">OFF</td><td></td><td></td><td></td><td></td><td></td></tr>`;
          }
          return `<tr>
            <td>${day}</td>
            <td>${escapeHtml(assignment.location || assignment.shift)}</td>
            <td>${escapeHtml(assignment.start || startFromTime(assignment.time))}</td>
            <td>${escapeHtml(lunchText(assignment))}</td>
            <td>${escapeHtml(splitText(assignment))}</td>
            <td>${escapeHtml(assignment.end || endFromTime(assignment.time))}</td>
            <td>${escapeHtml(assignment.hours ?? "")}</td>
          </tr>`;
        })
        .join("");
      return `<table class="bid-block">
        <tr class="bid-title">
          <th colspan="2">${escapeHtml(bid.bid)}</th>
          <th colspan="2">Driver Name:</th>
          <th>${escapeHtml(bid.type)}</th>
          <th>Total Hours</th>
          <th>${escapeHtml(bid.hours)}</th>
        </tr>
        <tr class="bid-meta">
          <td colspan="5">Cost estimate</td>
          <td colspan="2">${escapeHtml(bid.cost)}</td>
        </tr>
        <tr class="columns">
          <th>Day</th>
          <th>Run Information</th>
          <th>Clock In</th>
          <th>Times If</th>
          <th>Split</th>
          <th>Clock Out</th>
          <th>Hours</th>
        </tr>
        ${dayRows}
      </table>${(index + 1) % 2 === 0 ? '<div class="page-break"></div>' : ""}`;
    })
    .join("");

  return `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <style>
        body { font-family: Arial, sans-serif; color: #17324d; }
        .title { font-size: 22px; font-weight: 800; margin-bottom: 6px; }
        .subtitle { color: #4f6172; margin-bottom: 16px; }
        .summary { border-collapse: collapse; margin-bottom: 18px; }
        .summary td { border: 1px solid #ccd6df; padding: 8px 12px; }
        .summary .label { background: #e8f1f8; font-weight: 700; }
        .bid-block { border-collapse: collapse; width: 760px; margin: 0 0 18px 0; page-break-inside: avoid; }
        .bid-block th, .bid-block td { border: 1px solid #9fb0bf; padding: 7px 9px; font-size: 12px; }
        .bid-title th { background: #004b8d; color: white; font-size: 14px; text-align: left; }
        .bid-meta td { background: #f4f8fb; font-weight: 700; }
        .columns th { background: #c7e36b; color: #18324d; text-align: left; }
        .off { color: #7b8792; font-weight: 700; }
        .page-break { page-break-after: always; }
      </style>
    </head>
    <body>
      <div class="title">Schedule Optimization Tool</div>
      <div class="subtitle">Optimized bid package export</div>
      <table class="summary">
        <tr>
          <td class="label">Coverage</td><td>${Math.round((kpis.coverage || 0) * 100)}%</td>
          <td class="label">Bids Used</td><td>${escapeHtml(kpis.usedBids ?? "")}</td>
          <td class="label">Unfilled</td><td>${escapeHtml(kpis.unfilled || 0)}</td>
          <td class="label">Hard</td><td>${escapeHtml(kpis.hardViolations || 0)}</td>
          <td class="label">Cost</td><td>${escapeHtml(money(kpis.softCost || 0))}</td>
        </tr>
      </table>
      ${blocks}
    </body>
  </html>`;
}

function fullDayName(date) {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString(undefined, { weekday: "long" });
}

function startFromTime(time = "") {
  return String(time).split("-")[0] || "";
}

function endFromTime(time = "") {
  return String(time).split("-")[1] || "";
}

function lunchText(assignment) {
  if (assignment.lunch_out && assignment.lunch_in) return `${assignment.lunch_out} - ${assignment.lunch_in}`;
  if (assignment.lunch_out) return assignment.lunch_out;
  return "";
}

function splitText(assignment) {
  return assignment.lunch_out && assignment.lunch_in ? "Lunch" : "";
}

function loadSample() {
  state.uploads.shifts = sampleData.shifts;
  state.uploads.resources = [];
  state.uploads.routes = [];
  applyBidSettingsToInputs({ ftCount: state.fullTimeDriverCount, ptCount: 0, ftRate: 30, ptRate: 24 });
  els.shiftFileName.textContent = "sample shifts - 6 rows";
  els.routeFileName.textContent = "CSV or JSON";
  normalizeAll();
  state.result = null;
  render();
  toast("Sample data loaded");
}

function clearProject() {
  state.uploads.shifts = [];
  state.uploads.resources = [];
  state.uploads.routes = [];
  state.result = null;
  applyBidSettingsToInputs({ ftCount: state.fullTimeDriverCount, ptCount: 0, ftRate: 30, ptRate: 24 });
  normalizeAll();
  els.shiftFileName.textContent = "CSV or JSON";
  els.routeFileName.textContent = "CSV or JSON";
  render();
  toast("Workspace cleared");
}

function copyPython() {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard
      .writeText(els.pythonOutput.value)
      .then(() => toast("Python copied"))
      .catch(() => fallbackCopyPython());
    return;
  }
  fallbackCopyPython();
}

function fallbackCopyPython() {
  els.pythonOutput.focus();
  els.pythonOutput.select();
  const copied = document.execCommand("copy");
  toast(copied ? "Python copied" : "Copy failed");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function shortDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => els.toast.classList.remove("visible"), 2400);
}

function wireEvents() {
  els.shiftUpload.addEventListener("change", (event) => handleUpload(event, "shifts", els.shiftFileName));
  els.routeUpload.addEventListener("change", (event) => handleUpload(event, "routes", els.routeFileName));
  els.loadSample.addEventListener("click", loadSample);
  els.clearProject.addEventListener("click", clearProject);
  els.downloadProject.addEventListener("click", downloadProject);
  els.downloadResults.addEventListener("click", downloadResults);
  els.runOptimize.addEventListener("click", runOptimize);
  els.copyPython.addEventListener("click", copyPython);
  els.downloadPython.addEventListener("click", () => download("schedule-optimization-ortools.py", els.pythonOutput.value, "text/x-python"));
  els.schemaToggle.addEventListener("click", () => els.schemaPanel.classList.toggle("hidden"));
  window.addEventListener("resize", renderRouteMap);
  [els.fullTimeRate, els.partTimeRate].filter(Boolean).forEach((control) => {
    control.addEventListener("input", () => {
      applyBidSettingsToInputs();
      normalizeAll();
      state.result = null;
      render();
    });
  });

  document.querySelectorAll(".segment-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.mode = button.dataset.mode;
      updateModeButtons();
      state.result = null;
      render();
    });
  });

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => setTab(tab.dataset.tab));
  });

  [els.coverageWeight, els.fairnessWeight, els.travelWeight, els.respectAvailability, els.respectCapacity].filter(Boolean).forEach((control) => {
    control.addEventListener("input", () => {
      state.result = null;
      renderPython();
    });
  });

  document.querySelectorAll(".drop-zone").forEach((zone) => {
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      zone.classList.add("drag-over");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      zone.classList.remove("drag-over");
      const input = zone.querySelector("input");
      if (!event.dataTransfer.files.length) return;
      input.files = event.dataTransfer.files;
      input.dispatchEvent(new Event("change"));
    });
  });
}

function updateModeButtons() {
  document.querySelectorAll(".segment-button").forEach((item) => {
    const active = item.dataset.mode === state.mode;
    item.classList.toggle("active", active);
    item.setAttribute("aria-selected", String(active));
  });
}

wireEvents();
normalizeAll();
render();
