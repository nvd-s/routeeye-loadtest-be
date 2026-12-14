# RouteEye load testing: implementation, monitoring, constraints, and extension guide

Documented: 14 December 2026. This guide describes the implementation currently in the `routeeye-loadtest-be` standalone repository. It distinguishes measurements we collected from monitoring that still needs to be added.

## 1. What we have built

We built a repeatable **dashboard API load test**, a **capacity-analysis workflow**, and a **local browser console** to configure runs and understand results visually.

The test simulates dashboard sessions: each virtual user loads dashboard data, reads reports and alerts, opens a live vehicle stream, and refreshes on a 60-second cadence. It does not open a full Chrome instance per simulated user.

Work was isolated using Git worktrees based on fetched `origin/dev`:

| Location | Purpose |
|---|---|
| `C:\Naveed\routeeye\routeeye-loadtest-be` | Standalone load-test scripts, UI, local results, and documentation |
| `C:\Naveed\routeeye\loadtest-frontend` | Frontend source used to inspect the dashboard workload |
| `C:\Naveed\routeeye\Multitenant_Vehicle_Tracking_System_BackEnd` | Original backend checkout; left separate |
| `C:\Naveed\routeeye\routeeye_frontend` | Original frontend checkout; existing changes preserved |

The test worktrees use branch `test/dashboard-load-200`. Creating the worktrees did not switch the original checkouts to that branch. Files in the test worktree are not automatically copied into the original backend directory.

The inspected frontend commit was `6d4af4de9a524c67cfae8c816d15040e2f5871b8`; the backend base was `87cc375631e0a5235af3a710b80a184da2e303ad`. We did not independently verify that the deployed dev API was running exactly those commits.

## 2. Tools and architecture

| Component | What we use it for |
|---|---|
| Grafana k6 v2.4.0 | Generate HTTP traffic, simulate virtual users, check responses, calculate latency statistics, and evaluate thresholds |
| Node.js v24.15.0 | Authenticate, prepare inventory, orchestrate k6, hold SSE connections, read metrics, and serve the local console |
| Native Node HTTP/HTTPS, filesystem, child-process APIs | Implement the console and test companion without adding npm dependencies |
| HTML, CSS, browser JavaScript, SVG | User-count controls, progress, charts, endpoint table, and saved history |
| Git worktrees | Isolate test files while preserving existing development work |
| JSON and NDJSON files | Retain run configuration, raw metric samples, summaries, and analysis |

We use the **k6 executable locally**. We did not deploy Grafana dashboards, Prometheus, a cloud k6 service, or a server-side observability agent as part of this work.

```mermaid
flowchart TD
    UI[Browser: localhost:4178] --> Console[Local Node console server]
    Console --> Runner[run.cjs]
    Runner --> Prepare[prepare.cjs: login and inventory]
    Prepare --> Auth[Existing authentication service]
    Prepare --> Dev[Dev RouteEye API]
    Runner --> K6[k6: dashboard HTTP requests]
    Runner --> SSE[Node HTTPS: persistent SSE streams]
    K6 --> Dev
    SSE --> Dev
    K6 --> Files[Local results: NDJSON and JSON]
    Runner --> Files
    Files --> Reader[UI metric reader / CLI analysis]
    Reader --> UI
```

### Important files

Paths below are relative to `routeeye-loadtest-be`.

| File | Responsibility |
|---|---|
| `test/load/prepare.cjs` | Logs in once, finds organization/vehicle/route/stop inventory, and calculates dates |
| `test/load/dashboard.k6.js` | Dashboard request sequence, virtual-user configuration, payload checks, thresholds, and k6 summary |
| `test/load/run.cjs` | Runs preparation and k6, owns matching SSE streams, handles cancellation and the shared run lock |
| `test/load/series.cjs` | Runs the fixed capacity series and recovery check sequentially |
| `test/load/analyze.cjs` | Produces per-run endpoint/cycle/window statistics and aggregate capacity JSON |
| `test/load/verify-results.cjs` | Checks integrity of the fixed original series; not a generic test for any arbitrary history |
| `test/load/build-report.cjs` | Builds the dated report for the fixed dashboard series |
| `test/load/ui/server.cjs` | Local control API, process launching, saved history, and metric polling |
| `test/load/ui/metrics.cjs` | Incrementally reads k6 samples, builds chart data, and summarizes saved runs |
| `test/load/ui/index.html`, `app.js`, `style.css` | Console layout, interaction, charts, and tables |
| `test/load/ui/verify.cjs` | Checks console history, input bounds, origin/token checks, and credential-file isolation |
| `test/load/README.md` | Setup and command reference |

The analytics files such as `services/analytics/reportTasks.js`, `analyticsWorker.js`, and `workerDatabaseOptions.js` belong to the application being tested. They are not the load generator or UI monitor. This suite does not need changes to those files merely to generate load.

## 3. How to use the UI

```powershell
cd C:\Naveed\routeeye\routeeye-loadtest-be
npm run load:ui
```

Open **http://127.0.0.1:4178**.

1. Choose a user count with the number field, slider, or presets.
2. Choose a hold duration in seconds.
3. Select **Start dashboard test**.
4. Observe live response time, failures, cycle time, and stream counts.
5. Select **Stop current run** to cancel, or wait for the plateau plus completion allowance.
6. Use **View** in history to inspect a saved run.

The console supports 1–200 users and 65–1800 seconds per UI run. A 125-second hold permits startup and refreshes around 60 and 120 seconds; 305 seconds permits startup and five refreshes. Slow workflows can reduce completed cycles.

The two charts show:

- **Response over time:** switch between API p95, failure percentage, and completed requests/second in five-second windows. Gaps in latency mean no samples, not a zero-second response. The final window may be partial.
- **Load versus latency:** latest completed, non-stopped run at each user count. This is a comparison of different runs, not a controlled proof that load alone caused the difference. Dataset, deployment, caches, and unrelated dev traffic can change between runs.

The endpoint table compares p95 against the endpoint target. Overall pass/fail also considers request failures, payload validity, started sessions, and stream stability; green latency alone does not establish a pass.

The console is independent of the frontend's `src/config.js` and `src/config.json`. Changing those files does not change the test destination.

## 4. Dashboard workload we modeled

Target application page: `https://dev.routeeye.io/dashboard`.

Target API: `https://dev-api.routeeye.io/api`.

Preparation authenticates against the existing service at `https://da.routeeye.io/auth/login`. Login happens outside measured dashboard traffic, once per run. The resulting token is reused across virtual sessions.

The account's measured organization had **13 vehicles, 13 device IDs, 3 routes, and 17 stops**. Every virtual session used that same organization.

| Operation | API path relative to `/api` | When |
|---|---|---|
| Vehicle list | `/vehicle/organization` | Startup |
| Route and stop lists | `/route/organization`, `/stop/organization` | Startup and refresh |
| Initial vehicle positions | `/location/latest/{deviceId}` | Startup, one read per device |
| Current reports | `/report/runtime`, `/report/trip`, `/report/overspeed`, `/report/deviation` | Startup and refresh |
| Comparison reports | `/report/runtime`, `/report/trip` with previous-period dates | Startup and refresh |
| Alert counts | `/alert/counts` | Startup and refresh |
| Recent vehicle alerts | `/alert/organization/vehicle?limit=20` | Startup and refresh |
| Direction reads | `/vehicle/directions` | Startup and refresh; batches of up to 200 IDs |
| Live data | `/redis/stream` | One persistent stream per requested session |

Dates use **Asia/Kolkata**. The current trip request uses exact custom-day boundaries; other current reports use `today`. Previous-period requests use yesterday's equivalent elapsed period rounded down to 15 minutes.

The dashboard's comments say comparison reports are fetched once, but its shared report cache expires after 15 seconds even for settled entries. We modeled the observed source behavior: read comparison reports again on each 60-second refresh.

For the measured 13-device fleet:

```text
Startup GETs per user = 3 fleet lists + 13 locations + 6 reports + 2 alerts + 1 direction batch = 25
Refresh GETs per user = 2 lists + 6 reports + 2 alerts + 1 direction batch = 11
200-user startup = 5,000 GETs
Expected ongoing traffic = 200 * 11 / 60 = about 36.7 GETs/second, plus streams
```

This is a **closed-user model** (`constant-vus`): it maintains the requested number of virtual sessions, and each session finishes its sequence before proceeding. It does not enforce a fixed request arrival rate. A session normally waits for the remainder of its 60-second cycle; if its workflow exceeds 60 seconds, the next iteration starts after completion. The frontend's interval callbacks and browser connection behavior may differ under overload.

Map and report branches run in parallel. Initial location reads are issued in groups of six. Four current reports and two alert reads run together, followed by two comparison reports. This approximates the frontend's scheduling; it does not reproduce every browser task, cache decision, connection limit, or effect re-run. In particular, `batchPerHost` is a k6 batch option, not a universal concurrency limit on the asynchronous requests used here.

## 5. What we monitor

### API and workload measurements

| Metric | Meaning | Important limit |
|---|---|---|
| `http_reqs` | Completed HTTP request samples | Includes failed/time-out attempts; excludes login/inventory preparation and Node SSE requests |
| `http_req_duration` | HTTP send + wait + receive time | Excludes connection-blocked/connect/TLS time; not total page-load time |
| p50 / median | Typical request latency | Can hide a slow minority |
| p95 | 95% of samples are at or below this latency | Overall p95 combines endpoints with different costs |
| p99 / maximum | Tail and worst observed latency | Needs enough samples and repeated runs to interpret reliably |
| `http_req_failed` | k6 HTTP failure rate | Status 0 means no HTTP response, not an HTTP 500 from the server |
| `payload_valid` | HTTP 200 plus expected JSON shape | Structural checks, not complete business correctness or tenant isolation |
| `response_status` | Counts by endpoint and status | Raw samples retain endpoint tags rather than URLs |
| `dashboard_cycle_ms` | Time to complete the simulated API workflow | Includes sequencing and connection overhead; excludes end-of-cycle sleep and browser rendering |
| `dashboard_sessions_started` | VUs that started their initial workflow | Confirms requested sessions actually ran |
| `location_present` | Initial location responses that contain a position | `null` is accepted for a device without history; missing data is reported separately |
| `report_row_count` | Returned report rows per endpoint | Helps explain workload size; does not prove queries were expensive |
| Five-second request rate | Requests completed in a window divided by five | Completion rate, not offered traffic or simultaneous in-flight requests |

### Live-stream measurements

The Node companion measures attempted streams, HTTP/content-type acceptance, connection confirmations, handshake times, active/peak connections, unexpected disconnects, errors, bytes, and received events.

It subscribes every session to the prepared device list. Streams are started alongside the HTTP workload; their timing is not an exact reproduction of the browser waiting for initial locations before subscribing. Unsuccessful connections are not retried automatically.

Live stream progress is sampled every 15 seconds. The UI polls state and reads new HTTP metric samples about every two seconds. There is therefore expected display lag.

GPS age is sampled only when an event contains one of the explicit source timestamp fields recognized by the companion. In the original 200-user run, there were no recognized timestamp samples. We observed events and connection stability, but did not establish GPS freshness, completeness, or end-to-end delivery latency. Event counts can include predictions and other messages, not just unique GPS fixes.

### Load-generator health

`run.json` records the local companion's CPU usage, sampled RSS memory, event-loop p99 delay, local CPU/memory inventory, and optional Windows k6 process CPU/memory samples. These describe **the machine generating load**, not the dev server. They are useful for checking whether the generator may have constrained a run; they are not a full network or generator-saturation audit.

### Server monitoring not yet connected

We did **not** collect the following from the deployed app:

| Layer | Measurements to collect for bottleneck diagnosis |
|---|---|
| API server / container | CPU, memory, restarts, Node event-loop lag, requests in flight, per-endpoint timing |
| Analytics workers | Busy workers, queue depth/wait time, job duration, rejected jobs, cancellations, timeouts |
| MySQL / Prisma | Pool utilization/waits, active connections, slow queries, query plans, locks, DB CPU and I/O |
| Redis | Memory, connections, latency, cache hits/misses, pub/sub subscriptions and message delivery |
| Network / proxy | Connection limits, response/connection timeouts, bandwidth, dropped connections |

Collect these over the same timestamps as load-test results before concluding that a slow endpoint is CPU-bound, database-bound, or needs more workers. The source code supplies investigation candidates, not measured root causes.

## 6. Targets and operating constraints

These are engineering targets selected for this experiment, not existing contractual service guarantees.

| Constraint | Current value / rule |
|---|---|
| Environment | Fixed dev API; dashboard script rejects a different base URL |
| Users | Integer 1–200 in UI, runner, and k6 script |
| UI duration | Integer 65–1800 seconds |
| CLI duration | Integer 10–1800 seconds; very short runs may never finish an iteration |
| HTTP timeout | 30 seconds |
| SSE handshake deadline | 15 seconds |
| Completion allowance | Up to 35 seconds after the k6 plateau |
| Refresh cadence | Approximately 60 seconds per virtual session |
| HTTP failure rate | Strictly less than 1% |
| Valid payload rate | Strictly greater than 99% |
| Ordinary endpoint latency | p95 strictly below 1 second |
| Report latency | p95 strictly below 5 seconds |
| Dashboard API workflow | p95 strictly below 8 seconds |
| Session coverage | Requested number of sessions must start |
| Streams | Every requested stream confirms and remains open until the end without unexpected errors/disconnects |
| Concurrent runs | One shared run lock across CLI and console |
| Record operations | GET dashboard reads; normal authentication POST only |

No cache flush, data deletion, record seeding, direction update, alert creation, or telemetry publication is issued by this suite. Normal login/session/audit effects, cache updates, and SSE subscription lifecycle operations still occur; a test is not entirely free of server-side state changes.

All 200 users start together. This tests a synchronized opening/refresh burst and may be harsher than staggered real users. An arrival ramp or randomized session offsets would be a different workload and should have a distinct model/version when added.

The test uses **one account**, not 200 identities. It does not measure concurrent login throughput, role variety, multi-tenant isolation, or cold caches across many organizations. Shared report reuse is normal for this workload and was left enabled.

Other exclusions: actual browser paint/interaction performance, Google Maps quotas and billing, Firestore/layout loading, notification/chat delivery, device ingestion, long date ranges, large-fleet capacity, long-term leaks, and production capacity.

## 7. Results and what they mean

The final original series on 14 December 2026 produced:

| Sessions | Hold | GET requests | HTTP failure rate | API p95 | Initial-cycle p95 | Refresh-cycle p95 | Streams at end |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 25 | 65 s | 900 | 0% | 4.33 s | 7.72 s | 8.35 s | 25/25 |
| 50 | 65 s | 1,800 | 0% | 9.66 s | 14.92 s | 9.30 s | 50/50 |
| 100 | 65 s | 3,600 | 0% | 14.64 s | 23.72 s | 17.06 s | 100/100 |
| 200 | 305 s | 16,000 | 13.51% | 30.00 s | 46.45 s | 56.19 s | 196/200 |
| 1, recovery | 65 s | 36 | 0% | 3.41 s | 4.98 s | 5.14 s | 1/1 |

All tested levels from 25 upward missed at least one latency target. At 200, 2,162 requests ended without an HTTP response and four streams failed to connect within the test deadline. The 196 established streams remained connected. Later refreshes also had failures, so the issue was not limited to startup.

The one-user recovery run passed. This does **not** imply maximum capacity is one user: levels 2–24 were not measured in that series. We have demonstrated a failure at the requested 200-user workload, not discovered a precise capacity boundary or hardware headroom.

The later one-user UI validation had slow/time-out responses and was deliberately stopped to validate cancellation. It is a partial operational check, not a replacement for the complete original capacity series. Dev behavior can change over time.

See [the full dated report](dashboard-load-test-2026-12-14.md) and its [aggregate evidence](dashboard-load-test-2026-12-14.json).

Investigation priorities identified from source include repeated user/role DB reads, large nested fleet-list queries, sequential alert aggregation queries, and repeated comparison-report refreshes. Server metrics are required to establish which factors dominate.

## 8. Result files, interpretation, and credentials

Results live under `test/load/results/<timestamp>-<users>vu/`:

| File | Contains |
|---|---|
| `metrics.ndjson` | Timestamped raw k6 metric samples |
| `summary.json` | k6 aggregate metrics and threshold verdicts |
| `run.json` | User count, duration, inventory, SSE results, local process measurements, cancellation |
| `k6.log` | k6 output and failures; may contain endpoint URLs and query parameters |
| `ui-metrics.json` | UI-run measurements retained for charts and partial runs |
| `analysis.json` | CLI per-endpoint, cycle, and time-window analysis |

Aggregate files include `results/capacity.json` and `results/series.json`. Documentation reports are separate, shareable aggregate artifacts.

Credentials and the prepared token are in ignored `test/load/.local/` files. Do not commit or share this directory. Raw results are also ignored. URL/query/header metric tags are excluded, but raw logs can still contain identifiers in URLs; inspect before sharing.

The console binds to `127.0.0.1`, serves an explicit static-file allowlist, and validates host/origin plus a local control token for Start/Stop. It is a local development tool, not a public authenticated administration portal. Do not expose it with a public tunnel or external bind without redesigning authentication and access control.

Stopped runs remain partial and are excluded from the comparison chart. A run stopped before preparation finishes may have no result directory at all. Stopping sends cancellation, closes the companion streams, and interrupts k6; it does not undo completed reads or login/audit effects.

Live UI percentiles use locally calculated samples; final cards use k6 summary values where available. Small differences can arise from percentile aggregation. The UI reader caps its overall duration sample collection at 200,000 samples, so very large runs require a streaming histogram or another bounded statistical implementation before claiming accurate live all-run percentiles. Endpoint/bin arrays and disk usage also grow; the current tool is scoped to these short local runs.

## 9. Running and checking from the terminal

```powershell
cd C:\Naveed\routeeye\routeeye-loadtest-be

# One dashboard run
node test/load/run.cjs 10 125

# Original fixed series: 25, 50, 100, 200, then one-user recovery
node test/load/series.cjs

# Analyze completed results
node test/load/analyze.cjs

# Validate the original fixed series and regenerate its report
node test/load/verify-results.cjs
node test/load/build-report.cjs

# Validate the local console, while it is running, without generating load
node test/load/ui/verify.cjs
```

`K6_BIN` can override the executable path. The default is the workspace `.tools/k6/k6-v2.4.0-windows-amd64/k6.exe`. `LOAD_UI_PORT` can override port 4178. The test needs network access to the dev API and authentication service.

The fixed-series verifier and report builder encode the original dashboard series; they are not automatically suitable for a new module, a changed dataset, or arbitrary user counts.

## 10. How to add another module

**There is currently no module selector or module plug-in registry.** The console and runner launch `dashboard.k6.js` directly. Copying another script beside it will not make a new module appear in the UI.

Use the following process to add, for example, a Vehicle List module while preserving dashboard results.

### Step 1: Define a real user workflow

Inspect the module's frontend and API routes. If possible, capture its network requests from a single dev-account browser session. Record:

- Initial requests, dependencies, methods, query parameters, response shapes, and permission requirements.
- Pagination, search/filter behavior, data sizes, refresh cadence, and client caches.
- Whether it opens an SSE/WebSocket connection; how many connections and which subscriptions.
- Whether it can create/update/delete data, send notifications, or call paid third parties.
- A realistic session mix: merely viewing a page differs from repeatedly searching or exporting.

Start with the read-only workflow. Do not blindly replay every observed request: omit business mutations unless separately scoped and supplied with isolated fixtures and a data-preservation plan.

### Step 2: Add a versioned module definition

Introduce a server-owned allowlist, for example `test/load/modules.cjs`. This is a proposed extension, not an existing file:

```js
module.exports = {
  dashboard: {
    label: 'Dashboard',
    script: 'dashboard.k6.js',
    modelVersion: 'parallel-dashboard-v2',
    streamMode: 'vehicle-sse',
    refreshSeconds: 60,
  },
  vehicles: {
    label: 'Vehicle list',
    script: 'vehicles.k6.js',
    modelVersion: 'vehicles-v1',
    streamMode: 'none',
    refreshSeconds: 60, // Replace with the inspected module behavior.
  },
};
```

The server must resolve submitted module IDs through this allowlist. Never accept a user-supplied script path, shell command, or arbitrary target URL.

### Step 3: Implement the new k6 script

Create `test/load/vehicles.k6.js`. Reuse common request/auth/date helpers only after extracting them into a shared module with clear interfaces; the current dashboard helpers are private to its script.

The new script should:

1. Keep dev-only destination validation and the configured user/duration bounds.
2. Use the module's actual request order, concurrency, pagination, and think/refresh time.
3. Validate expected HTTP statuses and meaningful response fields, including valid empty responses.
4. Tag requests with stable endpoint names rather than raw URLs or identifiers.
5. Define endpoint-specific thresholds before running the test.
6. Record a module cycle metric, sessions-started metric, and explicit module/model version in the summary.
7. Produce `SUMMARY_FILE` output so the existing orchestrator can retain it.

For a paginated vehicle-list scenario, use the real page-size/query contract from the frontend. Do not guess parameter names or substitute an unpaginated endpoint and call it equivalent.

### Step 4: Update the runner and preparation

Modify `run.cjs` to accept a validated module ID, choose its allowlisted script, and pass that ID/version to k6 and results. Keep the shared single-run lock and Stop behavior.

Store at least `moduleId`, `modelVersion`, user count, duration, date scope, dataset counts, and stream mode in `run.json`. Include the module in result-directory naming or adapt history discovery accordingly.

Extend `prepare.cjs` only for data the module needs. A module without a map should not be rejected merely because it has zero tracked devices. Modules with no stream must skip the dashboard SSE companion; otherwise unrelated SSE traffic would distort the new test.

Where distinct-user testing is needed, explicitly add a credential/account pool and per-VU mapping rather than presenting copies of one token as distinct identities. Keep credentials outside tracked files and UI responses.

### Step 5: Update the console end to end

| File / area | Change needed |
|---|---|
| `ui/index.html` | Add the module selector and clear workload description |
| `ui/app.js` | Submit the selected module ID; display its cycle and connection semantics |
| `ui/server.cjs` | Return allowlisted modules, validate the ID, launch the right module, expose run metadata |
| `run.cjs` | Select script/preparation/streams; preserve cancellation and lock handling |
| `ui/metrics.cjs` | Read module metadata, recognize its cycle metric and stream policy |
| History filter | Currently accepts only `parallel-dashboard-v2`; make version/module selection explicit |
| Result-name filter | Currently expects a timestamp ending in `-<users>vu`; adapt if naming changes |
| Endpoint targets | Replace the dashboard name-based report heuristic with explicit module endpoint targets |
| Comparison chart | Group by module, model version, dataset/date scope, and comparable environment |

Do not mix Vehicle List p95 with Dashboard p95 just because both runs used 50 users. Do not require 50 SSE connections for a module that never opens a stream. A UI control is not complete until it changes the launched workload and saved metadata.

### Step 6: Extend analysis and verification

`analyze.cjs`, `series.cjs`, `verify-results.cjs`, and `build-report.cjs` currently contain dashboard-specific behavior. Generalize their module/cycle/stream handling or create separate explicit module variants.

The existing `ui/verify.cjs` checks a known 200-user dashboard record with 16,000 requests. Preserve it as a historical regression check if useful, but add fixture-based module tests rather than assuming every new run must have those counts.

Verify: module selection launches the intended script; unknown IDs/path traversal are rejected; metric counts reconcile; no-stream modules can pass without SSE; Stop works during preparation and during load; partial runs are not marked passed; and history/comparisons cannot merge incompatible workloads.

### Step 7: Validate and measure incrementally

Run one user first and compare emitted traffic with the real module. Then test low concurrency, intermediate levels, and the authorized target. Check whether the load generator is saturated and whether server monitoring is available. Record deployment, account/data scope, cache conditions, timestamps, duration, achieved traffic, errors, and latency.

For each module, produce a report distinguishing **functional validity**, **latency target compliance**, **stream behavior**, and **capacity conclusion**. If server resource telemetry is absent, state that hardware headroom and the root bottleneck remain unknown.

## 11. Changes to keep explicit

Before comparing a new run with a previous one, check whether any of these changed: deployment, endpoint sequence, module/model version, user/account distribution, fleet size/history, date range, polling cadence, startup ramp, cache policy, timeout, acceptance thresholds, or generator location.

A faster result after changing the workload or relaxing targets is not evidence that the application itself became faster. Preserve the original measurements and version changed workloads so the reason for any improvement is reviewable.

## Grafana Cloud reporting

Optional Grafana Cloud reporting is now available through the console checkbox or `npm.cmd run load:cloud`. See the [account setup and lead demo guide](grafana-cloud-demo.md). API execution and SSE checks stay local; API metrics stream to Grafana. Earlier sections describing local-only results document the original measurements.
