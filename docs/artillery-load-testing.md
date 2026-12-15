# RouteEye: 50-user load test with Artillery

> Dashboard load testing is currently disabled. Its commands and runner invocations are preserved but inactive. Use the [citizen-only load test](citizen-api-load-testing.md). The dashboard setup and results below are retained as historical documentation.

## Completed run — 14 December 2026

The dev test ran at approximately 17:55–17:57 IST using 50 virtual sessions, a 125-second requested session duration, and the saved account's 14 vehicles. All 50 sessions completed, all 2,400 API requests returned HTTP 200 with valid payload shapes, and all 50 SSE connections confirmed and remained healthy. The latency checks failed:

| Metric | Observed p95 | Target |
|---|---:|---:|
| Ordinary reads, total response time | 3.98 s | < 1 s |
| Reports, total response time | 26.12 s | < 5 s |
| Complete dashboard API cycle | 33.87 s | < 8 s |

Result: **50 users completed successfully, but response speed failed the selected performance targets**. This is a dashboard API/SSE test using one shared account. It does not prove capacity for 50 full browsers or independent users across organizations. No server telemetry was collected, so the root cause is not established.

Open the [shareable HTML report](artillery-50-users-2026-12-14.html). Raw evidence is retained locally under `test/load/results/2026-12-14T12-24-52-493Z-50vu-artillery/`. The actual session work extended to roughly 134 seconds because the final refresh was still in flight at 125 seconds.

## Run again

### Artillery Cloud dashboard

Set `ARTILLERY_CLOUD_API_KEY` in your local terminal, then run `npm.cmd run load:artillery:cloud`. This starts a new 50-user test with cloud recording, prints the Artillery dashboard URL, and retains local logs and reports. The key is inherited through the environment rather than passed in command arguments or saved in the scenario. Cloud recording sends test data to your Artillery account; ordinary runs remain local. Existing results are not uploaded retroactively.

[Artillery Cloud setup](https://www.artillery.io/docs/get-started/get-artillery)

From `C:\Naveed\routeeye\routeeye-loadtest-be`:

```powershell
npm.cmd install
npm.cmd run load:artillery
```

The default starts **50 virtual dashboard sessions within one second**, each lasting about **125 seconds**, with startup reads and refresh opportunities at 60 and 120 seconds. This is 50 users total, not 50 new users every second. Each user holds an SSE connection. Slow responses can extend a session; HTTP failures can end a user early. The report checks that all 50 users complete, and that all 50 streams confirm and remain healthy. The runner does not replace failed users to maintain a closed concurrency target.

Optional arguments:

```powershell
npm.cmd run load:artillery -- 50 305
npm.cmd run load:artillery:check
```

The check command runs unit tests and a real Artillery test against a local fixture; it sends no RouteEye traffic. A real dev run requires the existing ignored `test/load/.local/credentials.json` with your dev test account's email and password. Login and inventory preparation happen once, outside the measured requests. All virtual sessions share this account and organization.

## Workload and limits

- Dev dashboard APIs only: vehicles, routes, stops, initial positions, reports, previous-period comparisons, alert counts, recent alerts, and directions.
- One persistent SSE stream per user, including HTTP acceptance, confirmation message, and connection stability checks. Event arrival does not establish GPS freshness.
- Related HTTP reads run in parallel, with initial positions in groups of six. Fleet/map preparation precedes reports in this Artillery version; its scheduling differs from the earlier k6 version. Compare runs within the same model.
- No browser rendering, Google Maps, device ingestion, multi-tenant traffic, or 50 distinct logins. No business-data writes; normal login, cache, and subscription effects still occur.
- One shared lock prevents overlap with a test launched from this repo's k6 console/CLI. Do not run the separate backend worktree's test at the same time.

## Logs and report

Every run prints a directory under `test/load/results/<timestamp>-50vu-artillery/`:

| File | Purpose |
|---|---|
| `artillery.log` | Live progress, errors, metrics and threshold checks |
| `report.json` | Artillery aggregate metrics and interval samples |
| `report.html` | Browser-readable aggregate report to show your lead |
| `run.json` | User count, requested duration, inventory counts, timestamps and exit status |
| `scenario.json` | Generated scenario; may contain organization/device identifiers |

Open `report.html` in your browser after completion. It includes API response timing by endpoint, dashboard-cycle timing, request counts, failures, and SSE confirmations. Raw results are ignored by Git. The existing k6 console does not display Artillery results; use this HTML and terminal output.

To regenerate the latest available report and print its file path:

```powershell
npm.cmd run load:artillery:report
```

To follow a run's logs from another PowerShell terminal, use the directory printed when the run starts:

```powershell
Get-Content 'test/load/results/YOUR-RUN-DIRECTORY/artillery.log' -Wait -Tail 40
```

Node.js 22.18.0 or later is required by the installed Artillery version. A successful offline fixture check verifies the scripts against a local server; the dated 50-user report above is the evidence from RouteEye dev.

Targets are read-category p95 < 1 second, report-category p95 < 5 seconds, cycle p95 < 8 seconds, HTTP 200 rate > 99%, valid payload rate > 99%, all users completed, and all SSE connections confirmed and held. A failure exits nonzero and still generates a report when Artillery produced results. Missing required metrics also fail checks. Category latency targets do not independently enforce a latency target for every endpoint; inspect the endpoint table as well.

Artillery's built-in `http.response_time` measures time to first byte. Custom `routeeye.read_ms` and `routeeye.report_ms` use total response timing. These differ from k6's timing definitions. The test measures externally observed behavior; server, worker, MySQL, and Redis monitoring are needed to establish bottleneck causes.

`Ctrl+C` interrupts the run. A watchdog stops runs more than 180 seconds beyond the requested hold. Interrupted runs may lack a complete Artillery report and must not be treated as passing.

References: [Artillery load phases](https://www.artillery.io/docs/reference/test-script), [HTTP engine](https://www.artillery.io/docs/reference/engines/http), [automated checks](https://www.artillery.io/docs/reference/extensions/ensure).
