# Dashboard load test and capacity analysis — 2026-12-14

**The 200-session dev dashboard test did not meet every selected acceptance target.** Successful HTTP responses alone do not establish acceptable dashboard capacity.

Executed against https://dev.routeeye.io/dashboard and its API at https://dev-api.routeeye.io/api. The test exercised API traffic derived from the dashboard code; it did not launch 200 browsers. Final series: 14/12/2026, 11:47:16 to 14/12/2026, 11:59:44 IST.

## Environment and scope

- Branch: `test/dashboard-load-200`, created from fetched `origin/dev` in separate frontend/backend worktrees. Original working directories and existing changes were preserved.
- Inspected frontend commit: `6d4af4de9a524c67cfae8c816d15040e2f5871b8`; backend commit: `87cc375631e0a5235af3a710b80a184da2e303ad`. The deployed server commit was not independently verified.
- Organization 6: 13 vehicles, 3 routes, 17 stops, 13 device IDs. One supplied account was reused across independent virtual sessions. No 200-user account population was created.
- The test issued GET requests for dashboard data and normal login POST requests. Login/session/audit effects and report-cache/SSE lifecycle effects occurred. No delete or business-data mutation requests were issued, and existing application source files were not edited.
- k6 v2.4.0 for REST requests, Node.js for the matching persistent SSE connections. k6 Windows download SHA256: `aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3`.

## Workload and acceptance targets

Each user opens the fleet dashboard on Today, starts map and report request branches in parallel, and refreshes every 60 seconds. Startup makes 25 GET requests per user for this 13-device fleet; each refresh makes 11. Each session also holds one SSE connection subscribed to all 13 devices. The 200-user plateau ran for 305 seconds, followed by up to 35 seconds to finish in-flight work.

Targets were selected before the capacity runs: HTTP failures <1%, valid payloads >99%, ordinary-read p95 <1 second, report p95 <5 seconds, simulated complete API-cycle p95 <8 seconds, and every SSE connection confirmed and maintained without unexpected disconnects. Cycle time is a protocol-workload measure, not browser paint time. Empty location history is an accepted API `null` response and is counted separately.

HTTP request timeout: 30 seconds. SSE handshake timeout: 15 seconds; unsuccessful streams are recorded without automatic retry. Thus stream failures describe this connection deadline and startup pattern, not a proven hard server connection limit. API duration is k6 send/wait/receive time; cycle time also includes connection setup and workflow sequencing.

| Concurrent sessions | Plateau | GET requests | HTTP errors | API p95 | Initial cycle p95 | Refresh cycle p95 | Streams held | All targets |
|---:|---:|---:|---:|---:|---:|---:|---:|:---|
| 25 | 65s | 900 | 0.00% | 4.33 s | 7.72 s | 8.35 s | 25/25 | FAIL |
| 50 | 65s | 1800 | 0.00% | 9.66 s | 14.92 s | 9.30 s | 50/50 | FAIL |
| 100 | 65s | 3600 | 0.00% | 14.64 s | 23.72 s | 17.06 s | 100/100 | FAIL |
| 200 | 305s | 16000 | 13.51% | 30.00 s | 46.45 s | 56.19 s | 196/200 | FAIL |
| 1 (recovery) | 65s | 36 | 0.00% | 3.41 s | 4.98 s | 5.14 s | 1/1 | PASS |

## 200-session endpoint results

| Endpoint group | Requests | p50 | p95 | p99 | Maximum | HTTP failures | Invalid payloads |
|---|---:|---:|---:|---:|---:|---:|---:|
| deviation | 1200 | 22.15 s | 30.01 s | 30.01 s | 30.03 s | 257 | 257 |
| overspeed | 1200 | 22.55 s | 30.01 s | 30.01 s | 30.03 s | 262 | 262 |
| runtime | 1200 | 22.15 s | 30.01 s | 30.01 s | 30.03 s | 241 | 241 |
| trip | 1200 | 23.72 s | 30.01 s | 30.01 s | 30.03 s | 200 | 200 |
| previous_runtime | 1200 | 21.95 s | 30.00 s | 30.01 s | 30.02 s | 400 | 400 |
| previous_trip | 1200 | 22.12 s | 30.00 s | 30.01 s | 30.02 s | 400 | 400 |
| alert_counts | 1200 | 17.95 s | 28.18 s | 29.15 s | 29.43 s | 178 | 178 |
| vehicles | 200 | 19.27 s | 27.88 s | 28.28 s | 28.57 s | 10 | 10 |
| stops | 1200 | 16.68 s | 27.09 s | 29.14 s | 29.34 s | 143 | 143 |
| routes | 1200 | 15.02 s | 25.13 s | 28.50 s | 29.28 s | 61 | 61 |
| recent_alerts | 1200 | 12.90 s | 23.15 s | 27.65 s | 28.61 s | 10 | 10 |
| latest_location | 2600 | 5.95 s | 11.82 s | 16.75 s | 19.95 s | 0 | 0 |
| directions | 1200 | 0.95 s | 5.89 s | 9.11 s | 9.86 s | 0 | 0 |

Failed targets: `http_req_duration{name:previous_runtime}: p(95)<5000`; `http_req_duration{name:runtime}: p(95)<5000`; `http_req_duration{name:routes}: p(95)<1000`; `dashboard_cycle_ms: p(95)<8000`; `http_req_duration{name:overspeed}: p(95)<5000`; `http_req_duration{name:previous_trip}: p(95)<5000`; `http_req_duration{name:deviation}: p(95)<5000`; `http_req_duration{name:alert_counts}: p(95)<1000`; `http_req_failed: rate<0.01`; `http_req_duration{name:latest_location}: p(95)<1000`; `http_req_duration{name:stops}: p(95)<1000`; `http_req_duration{name:vehicles}: p(95)<1000`; `http_req_duration{name:trip}: p(95)<5000`; `payload_valid: rate>0.99`; `http_req_duration{name:recent_alerts}: p(95)<1000`; `http_req_duration{name:directions}: p(95)<1000`.

Response status totals: no HTTP response (status 0): 2162; HTTP 200: 13838. Raw timeout/error details are in the local k6 log.

## Capacity interpretation

Only the single-session recovery check met all targets in the final series. Levels 2 through 24 were not tested, so this does not establish a maximum capacity of one user. The requested 200-session workload was executed, but should not be declared supported under these targets. Lower-level runs are short probes, so the exact capacity boundary requires repeated, finer-grained levels around the first consistent failure.

At 200 users the expected ongoing read rate is 200 × 11 / 60 = **36.7 requests/second**, with a target of 200 open streams and an initial 5,000-request burst. Observed peak completed traffic was **850 requests in one second**; observed completion rate after the first 60 seconds was **36.0 requests/second**. This closed-user workload naturally waits between refreshes; slow cycles can reduce achieved traffic. 200 active sessions do not mean 200 continuously in-flight HTTP requests.

Requests finishing in the first 60 seconds: 5000, including 474 failures; p95 26.54 s. Requests finishing after 60 seconds and within the requested plateau: 8814, including 1600 failures; p95 30.00 s. A further 2186 requests finished during graceful stop and are included in overall results, but excluded from the plateau completion-rate calculation.

196 of 200 requested streams confirmed subscriptions; 196 remained connected at test end, with 0 unexpected disconnects and 4 errors. 316840 non-handshake/non-heartbeat events were observed. No recognized source timestamp samples were available, so GPS freshness and end-to-end delivery latency were not established.

Latest-location availability: 76.92% of initial location responses contained a position. Missing history is a dataset limitation, not an HTTP-capacity failure.

| Report | Minimum returned rows | Maximum returned rows | Samples |
|---|---:|---:|---:|
| trip | 6 | 6 | 1000 |
| overspeed | 0 | 1 | 938 |
| deviation | 1 | 1 | 943 |
| runtime | 13 | 13 | 959 |
| previous_trip | 11 | 11 | 800 |
| previous_runtime | 13 | 13 | 800 |

Report-row statistics and the single-organization fleet size limit how far these results generalize. Small or empty event reports do not exercise the cost of a busy production day or larger historical ranges.

## Investigation priorities

The endpoint measurements identify where to investigate; no server-side CPU, memory, worker-queue, MySQL or Redis metrics were available to prove a resource bottleneck or estimate hardware headroom.

1. Correlate slow endpoint windows with MySQL pool wait time, slow queries, Node event-loop delay and server CPU. Read-only fleet endpoints still authenticate each request through a Prisma user/role lookup in `middleware/authentication.js`.
2. Profile fleet response size and nested relation loading. `services/RouteServices.js:getRoutesByOrganizationService` includes coordinates, vehicles/drivers, schedules and organization, then loads stop-name mappings. Evaluate a smaller dashboard-specific projection or tenant-scoped caching after measuring query cost.
3. Profile alert counts. `services/AlertServices.js:getAlertCountsByOrganizationService` performs four sequential count/grouping queries. Consider a consolidated aggregate and suitable indexes or a short-lived tenant/date-scoped cache once execution plans are available.
4. Resolve repeated comparison-report refreshes in the frontend if they are unnecessary: `Dashboard.jsx` calls them after every tick, and `reportRequestCache.js` expires even historical entries after 15 seconds. At 200 users these account for 400 GETs/minute. No behavior was changed as part of this measurement task.
5. Repeat with distinct users/organizations, realistic busy-day telemetry and larger fleets, then run a longer soak. Measure browser responsiveness separately with a small number of browser sessions while API load is present.

These are source-based investigation candidates, not measured root causes. Shared report caches were left intact, and unrelated dev activity was not isolated.

## Reproduction and evidence

See [test instructions](../test/load/README.md). Run `node test/load/series.cjs` after the smoke check, then `node test/load/analyze.cjs` and `node test/load/build-report.cjs`. Credentials/tokens and raw results are gitignored. The adjacent JSON file contains sanitized aggregate evidence for the final series; raw `summary.json`, `metrics.ndjson`, `run.json` and logs remain locally under `test/load/results/`.

Calibration results were retained locally but excluded from the table: an initial location-shape check rejected accepted `null` values, and an earlier workload serialized map/report startup. The final series uses the corrected parallel model and response semantics throughout.

Excluded: 200 real browsers, login throughput, Google Maps/Firestore/notification/chat capacity, multi-tenant isolation, device-ingestion load, long date ranges, long-term leaks, maximum capacity and server resource headroom.
