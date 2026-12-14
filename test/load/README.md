# Dev dashboard load test

For architecture, monitoring definitions, constraints, results interpretation, and adding another module, see [the complete load-testing guide](../../docs/load-testing-guide.md).

This suite targets only `https://dev-api.routeeye.io/api`, using the fleet dashboard's **Today** workload. Application source and records are not modified. Authentication creates the normal login/session/audit effects. Report caches and SSE subscriptions operate normally; no cache flush, seed, telemetry publish, direction update, alert creation, or delete is performed.

## Run on Windows

### Use the visual console

From `C:\Naveed\routeeye\routeeye-loadtest-be` run:

```powershell
npm run load:ui
```

Open **http://127.0.0.1:4178**. Choose **1–200 concurrent users**, set a **65–1800 second** hold duration, then select **Start dashboard test**. A 125-second run includes startup and two refresh opportunities; use 305 seconds for a longer 200-user check. Allow up to 35 additional seconds for in-flight requests.

The console shows live API p95, failures, dashboard-cycle p95, SSE connections, five-second trend charts, endpoint targets, and saved runs. Select **View** in history to inspect a previous run. The comparison chart uses the latest completed result at each user count; stopped runs are excluded. Empty trend gaps mean no requests completed in that window, not zero latency.

**Stop current run** closes the test streams and interrupts k6, retaining partial results as **Stopped**. One test can run at a time across the UI and CLI. Keep this terminal running; Ctrl+C shuts down the console and requests cancellation of its active run.

Credentials stay in the ignored `.local/credentials.json` file and are never sent to the browser. The console binds only to localhost, targets the dev API, and is independent of `routeeye_frontend/src/config.js` and `config.json`. It does not require changing your app's API configuration. The saved account is reused for virtual sessions; this is not a 200-distinct-account browser test.

Run `node test/load/ui/verify.cjs` with the console running to check history, saved metrics, local-only controls and input validation without starting additional load.

Install the official Grafana k6 executable, then set `K6_BIN` to its absolute path (or use the workspace `.tools/k6/k6-v2.4.0-windows-amd64/k6.exe` default). This test was built with k6 v2.4.0 and Node v24.15.0. No npm dependencies are required.

Create the ignored `test/load/.local/credentials.json`:

```json
{"email":"YOUR_DEV_TEST_EMAIL","password":"YOUR_DEV_TEST_PASSWORD"}
```

From the standalone repository:

```powershell
node test/load/run.cjs 1 65
node test/load/run.cjs 25 65
node test/load/run.cjs 50 65
node test/load/run.cjs 100 65
node test/load/run.cjs 200 305
node test/load/analyze.cjs
```

Run levels sequentially and inspect smoke-test authentication/shape checks before increasing concurrency. `run.cjs` returns nonzero for a k6 or SSE failure. The 35-second graceful-stop period lets in-flight work finish; it can extend elapsed time beyond the requested plateau. Ctrl+C closes test streams and interrupts k6.

After the smoke check, `node test/load/series.cjs` runs 25, 50 and 100 users for 65 seconds each, 200 users for 305 seconds, then a one-user recovery check for 65 seconds. Each lower level allows initial load and a 60-second refresh; the 200-user level allows six cycles per session. Slow cycles can reduce the completed cycle count because this is a closed-user workload. Performance threshold failures are recorded and do not prevent measuring the authorized higher levels. Authentication/startup failures that produce no complete result stop the series.

The series analyzes the completed measurements, verifies their counts/session coverage, and writes a dated report plus sanitized aggregate JSON under `docs/`. Its final exit code is nonzero when any level fails acceptance targets. To regenerate artifacts from an existing series, run `analyze.cjs`, `verify-results.cjs` and `build-report.cjs` in that order.

## Workload

Each k6 VU represents a persistent dashboard user, with one matching SSE connection held by the Node companion:

- Initially read fleet vehicles, routes, stops and one latest-location request per device.
- Read current runtime, trip, overspeed and route-deviation reports, alert counts and 20 recent vehicle alerts, plus directions in batches of 200 device IDs.
- Refresh current reports, two previous-period comparison reports, alerts, routes/stops and directions every 60 seconds. Vehicles and initial locations are not repeatedly reloaded. Although the dashboard's comparison-report comment says they are fetched once, its shared report cache expires after 15 seconds even for `settled` entries; this suite follows the actual behavior.
- Use Asia/Kolkata day boundaries. Trip uses the exact custom-day range used by the frontend, while the other current reports use `today`. Previous-period comparison uses yesterday's same elapsed time rounded down to 15 minutes.
- Send report requests with the frontend's four-request limit; allow two alert requests alongside them. Latest-location requests are capped at six concurrent requests per VU.
- Validate HTTP 200 **and** JSON response structure. Empty report rows are permitted; errors returned as HTTP 200 are rejected when they lack the expected report shape or set `success:false`.
- Track SSE HTTP status, connection confirmation, concurrent streams, unexpected disconnects, event volume and handshake time. Idle streams do not prove real-time GPS delivery. GPS freshness is only measured when explicit source timestamps exist.

Source references are the matching `dev` frontend files: `src/components/dashboard/New/Dashboard.jsx`, `src/components/dashboard/DashboardMap.jsx`, `src/services/fleetListsApi.js`, `src/components/manageData/reportsApi.js`, `src/pages/alerts/AlertsApis.js`, and `src/utils/vehicleDirectionCache.js`.

## Acceptance targets chosen before the test

- HTTP failures <1%; valid payloads >99%.
- Each ordinary read endpoint p95 <1 second; each report endpoint p95 <5 seconds.
- Dashboard API cycle p95 <8 seconds. This measures the simulated network sequence, not browser paint time.
- Every requested virtual session starts. Every matching SSE stream confirms its subscription, remains connected until the end, and has no unexpected disconnect/error.

Thresholds are proposed engineering targets, not an existing contractual SLO. A 200-user level can fail on latency even when it returns no HTTP errors.

## Results and capacity interpretation

Each ignored `results/<timestamp>-<users>vu/` directory contains `summary.json`, `metrics.ndjson`, `run.json`, `k6.log`, and generated `analysis.json`. `analyze.cjs` also writes aggregate `results/capacity.json`. NDJSON excludes URL/query/header system tags; credentials and tokens stay in `.local/`. Do not commit or share `.local/`.

Use the highest passing **tested** level as a workload-specific capacity lower bound. A passing 200-user test establishes support for this short test with this fleet size and polling frequency; it does not establish the maximum, headroom, multi-tenant performance, or production capacity. Do not equate active sessions with simultaneous requests: users normally wait between refreshes. Startup deliberately creates a synchronized request burst.

This suite uses one supplied account across independent virtual sessions in one organization. It does not test 200 distinct identities, login throughput, Google Maps quotas, Firestore/layout loading, notification/chat services, browser JavaScript/rendering, long date ranges, device ingestion, or a long soak. It does not flush shared caches; cross-user report reuse is part of the normal workload.

Server CPU/memory, event-loop lag, worker queues, MySQL connection utilization/slow queries and Redis memory/connections require server-side monitoring to attribute bottlenecks or calculate hardware headroom. The companion's process metrics describe the load generator, not the server. Do not report inferred server resource utilization as a measurement.

## Grafana Cloud reporting

Optional Grafana Cloud reporting is now available through the console checkbox or `npm.cmd run load:cloud`. See the [account setup and lead demo guide](../../docs/grafana-cloud-demo.md). API execution and SSE checks stay local; API metrics stream to Grafana. Earlier sections describing local-only results document the original measurements.
