# Citizen API load testing

Dashboard testing is disabled for now. Its source and historical reports remain, its runner/listener invocations are commented out, and original npm commands are preserved in `package.json:_disabledDashboardScripts`.

## Critical API review and stronger checks

The current suite uses `citizen-v2-semantic-endpoint` validation. Every selected operation now has its own p95 < 1 second check, as well as the aggregate check. The historical run below passed its older pooled check; it is not evidence that the revised endpoint-level checks pass.

The review also strengthened verification of:

- Correct citizen identity after mapping and profile reads, allowing coordinate rounding during persistence.
- Actual saved alert time and alarm state, rather than only an HTTP 200 response.
- Uploaded photo keys belonging to the expected citizen and purpose, and the returned signed URL referring to that key.
- Photo references on collection marks, pickups, and complaints.
- One collection-status row updated from not collected to collected for the correct day.
- The created pickup and complaint appearing in the citizen's lists.
- Pickup coordinates, tomorrow's chosen slot, an incremented version after edits, cancellation state, and persisted reply text.
- Complaint reply text appearing on later detail reads.
- Unread-only inbox results containing only unread entries.

The supplied examples contain several historical details that cannot be replayed literally: replace `Authorization;` with `Authorization: Bearer <citizen-token>`; Google login returns `{token, subscriber}`; old November pickup dates have expired; and current address mapping uses ward boundaries rather than trusting the sample `stopId`. The suite derives dates in Asia/Kolkata and maps only its test accounts inside a verified dev ward.

Limits remain explicit: Google authentication is not measured with server-issued fixture tokens, account deletion is disabled, notifications are test fixtures without push delivery, and a 68-byte image is not a large-photo performance test. Mark-all-read can be idempotent when the fixture inbox was already read, so this does not establish bulk performance on a large unread inbox. Driver operations in the supplied notes stay outside citizen scope.

## Completed 50-user run — 15 December 2026

### Latest: stronger semantic and per-operation checks

The repeat run at approximately **11:57–12:00 IST** used validation version `citizen-v2-semantic-endpoint`. All **50 distinct citizens completed**, all **7,114 requests** passed expected status and saved-state/ownership checks, and all **29 selected operation variants** were validated for every user. No invalid responses or failed users were recorded.

The result is **FAILED LATENCY CHECKS**, with these two operations exceeding the selected p95 < 1 second target:

| Critical operation | Total-response p95 | Result |
|---|---:|---|
| `POST /citizen/special-pickup` | 1,863.5 ms | Above target |
| `POST /citizen/special-pickup/photo` (special-pickup purpose) | 1,300.1 ms | Above target |

The other 27 measured operation variants met their p95 targets in this run. Pooled p95 was **713.5 ms**, showing why the pooled check alone was insufficient. The upload test used a tiny 68-byte PNG. These observations require server/storage telemetry before attributing the latency to a particular component.

The fixture audit confirmed 50 intact test accounts, 50 owned pickups cancelled, 50 owned complaints, 50 test notifications read, and 150 uploaded photo references retained. No deletion ran. Google login remains excluded; driver and staff APIs remain outside scope. Raw evidence: `test/load/results/2026-12-15T06-27-45-755Z-50vu-citizen/`. This run was local, not cloud-recorded.

Open the [latest critical citizen API report](citizen-50-users-critical-2026-12-15.html).

### Earlier run: pooled checks only

The citizen-only test ran at approximately **11:29–11:32 IST**. All 50 distinct test citizens completed. **7,138 requests** returned their expected HTTP 200/201 status and passed structural checks; there were **zero failed users and zero invalid responses**. All 29 selected operation variants were validated for every citizen. Aggregate total-response p95 was **854.2 ms** and p99 was **1,436.8 ms**. All configured checks passed.

This aggregate pass does not mean every endpoint met one second: profile p95 was **1,939.5 ms**, pickup creation **1,652.8 ms**, complaint photo upload **1,556.5 ms**, pickup cancellation **1,525.7 ms**, and complaint creation **1,465.9 ms**. Review the per-operation results before describing the application as meeting an endpoint-level latency target.

The post-run audit confirmed 50 intact test accounts, 50 newly created owned pickups cancelled, 50 owned complaints, 50 test inbox notifications read, and 150 uploaded photo references retained. No account deletion was executed. The audit covers fixture ownership/state, not unrelated concurrent activity across the entire database.

Open the [shareable citizen report](citizen-50-users-2026-12-15.html). Raw evidence is in `test/load/results/2026-12-15T05-59-32-036Z-50vu-citizen/`. This run was local and was **not** recorded to Artillery Cloud; use the cloud command below for a future recorded run. Google login was not measured, and deletion was explicitly excluded.

This suite implements only the citizen operations in the supplied API list. Staff, driver, OTP, device registration, and SSE APIs are outside this selected scope. Account deletion is disabled by user instruction.

## Run

From `C:\Naveed\routeeye\routeeye-loadtest-be`:

```powershell
npm.cmd run load:citizen
```

Default: **50 distinct test citizens** start within one second and run for approximately **125 seconds** each. Each citizen executes the write lifecycle once, then refreshes the selected read APIs sequentially with a ten-second pause between refresh rounds. Slow requests can extend the session. Failed users are not replaced. This is not 50 new users per second.

The existing 50 provisioned fixtures are stored in ignored `test/load/.local/citizen-fixtures.json`. The runner verifies that every token maps to its own load-test account before issuing measured writes. Atomic per-run claims assign each fixture once across Artillery workers.

Other sizes and durations:

```powershell
npm.cmd run load:citizen -- 10 125
npm.cmd run load:citizen:check
npm.cmd run load:citizen:report
```

Cloud recording (set the Artillery key in the same terminal):

```powershell
$env:ARTILLERY_CLOUD_API_KEY = Read-Host 'Artillery API key'
npm.cmd run load:citizen:cloud
```

The terminal prints the cloud report link when cloud recording is enabled. Normal local runs do not appear in Artillery Cloud. Scripts contain no citizen tokens or Google ID tokens; credentials are loaded from the ignored local fixture file at runtime. Local results can contain test IDs and signed upload URLs and must be reviewed before sharing.

## Selected coverage

| API | Actions |
|---|---|
| `GET /citizen/me` | Profile |
| `POST /citizen/stop` | Map each new test citizen's address inside a verified dev ward |
| `GET /citizen/next-collection` | Next collection; no assigned truck is an accepted nullable state |
| `GET /citizen/collection-schedule` | Current India service day |
| `GET /citizen/special-pickup/slots` | Available slot definitions |
| `GET /citizen/preferences` | Preferences and alarm switch |
| `PUT /citizen/preferences` | Change alert time, turn alarm off, turn alarm on |
| `POST /citizen/special-pickup/photo` | Three purposes: special-pickup, grievance, collection |
| `POST /citizen/collection-status` | Not collected, then collected; verify both reference the same row |
| `GET /citizen/collection-status` | Current month history |
| `POST /citizen/special-pickup` | New test-owned pickup with uploaded photo |
| `GET /citizen/special-pickup` | Own pickup list |
| `GET /citizen/special-pickup/:id` | Newly created pickup detail |
| `PATCH /citizen/special-pickup/:id` | Reschedule to tomorrow's afternoon slot, then cancel; carry current version |
| `POST /citizen/special-pickup/:id/comment` | Comment only on the newly created pickup |
| `POST /citizen/grievance` | New test-owned complaint with photo |
| `GET /citizen/grievance` | Own complaints |
| `GET /citizen/grievance/:id` | Newly created complaint detail |
| `POST /citizen/grievance/:id/comment` | Comment only on the newly created complaint |
| `GET /citizen/notifications` | Full inbox and unread-only inbox |
| `PUT /citizen/notifications/:id/read` | Read the notification seeded for this test citizen |
| `PUT /citizen/notifications/read-all` | Only the test citizen's inbox |

These are **29 named operation variants**, including different payloads and photo purposes, across 22 method/path combinations.

### Explicit exclusions

- `DELETE /citizen/me`: never executed. Existing data and test accounts are not deleted.
- `POST /citizen/auth/google`: not load-tested in the seeded-account run. Current backend code requires a Firebase token with the genuine `google.com` provider; custom Firebase tokens would not be valid substitutes. Test accounts are provisioned through the dev database and receive the application's standard citizen JWT through its server-side signer. Thus the load test covers authenticated citizen APIs, not Google account creation or Google sign-in throughput.
- Staff and driver operations in the pasted list: excluded because the final scope is citizen only.

With genuine Google-backed test identities, optional `googleIdToken` fields can be supplied for every fixture to include the real login endpoint. This must represent each fixture's actual Google identity; it is not synthesized by the seeder.

## Test data and provisioning

The initial provisioning created **50 new citizens** with a unique `citizen-load-<timestamp>` prefix, `LoadTest` names, and reserved `@example.invalid` emails. No existing citizen is reused, updated, or deleted. One inbox notification is inserted per new citizen without sending a push message. No device tokens are registered.

`load:citizen:seed` is a create-only setup command. It uses the sibling backend's existing `.env`, Prisma client, ward-boundary helper, and standard citizen token signer. Before writing, it verifies the configured `irisidea` database's sites against the fixed dev API. It checks the first new citizen's identity on the dev API before creating further accounts. Provisioning is outside measured load. The script refuses to overwrite an existing fixture file; retain it as an audit trail. It does not modify the backend's code, authentication checks, or deployment.

During each full run, writes are restricted to the new test citizens and their own records. Each user uploads a 68-byte PNG for each purpose, creates one pickup and one complaint, adds comments, and cancels the new pickup. The collection mark and preference changes belong to the test account. Uploads and records remain after testing, as requested. This fixture verifies upload plumbing; it does not establish performance for large photos or a citizen with a large history.

The fixture accounts share one test ward. That exercises 50 identities in a ward, not 50 different wards or organizations. Empty schedules, lack of assigned vehicles, warm caches, shared infrastructure, and unrelated dev traffic affect interpretation.

## Results and checks

Each run writes `test/load/results/<timestamp>-50vu-citizen/`:

| File | Purpose |
|---|---|
| `artillery.log` | Progress, errors, metrics, and threshold checks |
| `report.json` | Native Artillery measurements and interval samples |
| `report.html` | Readable per-operation totals, p95, failures, and excluded coverage |
| `run.json` | Scope, timings, outcome, and fixture IDs, without tokens |
| `claims/` | Per-user audit of test-created pickup, complaint, collection, notification and upload references |
| `scenario.json` | Generated token-free Artillery HTTP scenario |

Requests must return their expected HTTP status and pass the semantic checks above. A failed validation ends that user's scenario; dependent calls never continue with missing IDs. Coverage checks require at least one validated response per operation per requested user, all users completed, and over 99% valid requests. Revised runs enforce total-response p95 below 1 second for every selected operation and the aggregate. These are engineering test targets, not contractual SLAs. Historical runs retain their original verdicts and validation definitions. Artillery's built-in HTTP response-time metric measures time to first byte; `citizen.*_ms` metrics measure total response time.

Missing samples and excluded operations are shown explicitly and are not counted as successful coverage. Logs and reports remain available even for failed checks. A watchdog stops runs that exceed the requested session duration by 180 seconds. No user-facing records are deleted for cleanup.
