# Schedule Optimization Tool

Schedule Optimization Tool is an online front end for planning driver bid packages from schedules and run-cut files. It accepts CSV or JSON uploads, creates the minimum number of bids needed for full coverage, calls a Python OR-Tools API when deployed, keeps a browser-side preview fallback, and generates Python that can be run with Google OR-Tools.

For online deployment, see `DEPLOYMENT.md`.

## Supported Inputs

Shifts:

```csv
id,date,start,end,role,location,demand,run_type,risk
R-100,2026-05-11,08:00,14:00,nurse,North,1,regular,5
```

Bids are generated automatically as `Bid 1`, `Bid 2`, `Bid 3`, and so on. You enter only the FT and PT hourly rates; the optimizer reports the MVP FT/PT mix in the results.

Run-cut sheets can also be uploaded in the "Routes / runs" input. The tool recognizes the side-by-side format with columns like:

```csv
Run Name,Day of Week,Clock-In,Pull-out,Lunch-Out,Lunch-In,Clock-Out,Total hours,Total Hours (decimal),Schedule
101,Mon - Fri,4:10,4:31,8:10,8:40,12:40,8:00:00,8.00,04:10 - 12:40
```

## Notes

- The browser optimizer is intentionally fast and heuristic-based.
- When deployed or run locally with the included Docker/FastAPI backend, the app calls `/api/optimize` and solves with OR-Tools.
- Shift assignment applies hard constraints for full coverage, one run per day, rest gaps, PT/FT weekly caps, standby share, standby hour accounting, and weekly start drift.
- The bid objective is 100% coverage first, fewest bids second, then lowest labor cost and schedule-quality penalties. Full-time bids get a soft preference over part-time bids.
- Results export as `schedule-bids.xls` with runs assigned to `Bid 1`, `Bid 2`, `Bid 3`, and so on.
- The Python tab produces OR-Tools CP-SAT code for shift assignment.
