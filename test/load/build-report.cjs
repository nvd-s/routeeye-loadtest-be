const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const raw = JSON.parse(fs.readFileSync(path.join(root, 'results/capacity.json')));
const series = JSON.parse(fs.readFileSync(path.join(root, 'results/series.json')));
const runs = series.map(s => {
  const r = raw.find(r => r.directory === s.directory);
  if (!r || r.modelVersion !== 'parallel-dashboard-v2') throw new Error('Missing completed final-model run');
  return { recovery: s.recovery, users: r.users, requestedSeconds: r.requestedSeconds, startedAt: r.startedAt, finishedAt: r.finishedAt,
    modelVersion: r.modelVersion, organizationId: r.organizationId, counts: r.counts, devices: r.devices,
    pass: r.pass, thresholdsFailed: r.thresholdsFailed, requests: r.requests, failureRate: r.failureRate,
    invalidPayloadRate: r.invalidPayloadRate, overallLatencyMs: r.overallLatencyMs, cycleMs: r.cycleMs,
    endpoints: r.endpoints, peakCompletedRequestsPerSecond: r.peakCompletedRequestsPerSecond,
    steadyCompletedRequestsPerSecond: r.steadyCompletedRequestsPerSecond,
    timeWindowCounts: r.timeWindowCounts, timeWindowLatencyMs: r.timeWindowLatencyMs,
    reportRowCounts: r.reportRowCounts, locationAvailability: r.locationAvailability,
    streams: { requested: r.streams.requested, opened: r.streams.opened, confirmed: r.streams.connectedMessages,
      activeAtEnd: r.streams.activeAtEnd, peakActive: r.streams.peakActive,
      unexpectedDisconnects: r.streams.unexpectedDisconnects, errors: r.streams.errors,
      bytes: r.streams.bytes, events: r.streams.events, telemetryEvents: r.streams.telemetryEvents,
      sourceTimestampSamples: r.streams.telemetryAgeMs.length, handshakeMs: r.sseHandshakeMs },
    generator: r.generator };
});
const target = runs.find(r => r.users === 200);
const recovery = runs.find(r => r.recovery);
const passing = runs.filter(r => r.pass);
const maxPassed = passing.length ? Math.max(...passing.map(r => r.users)) : null;
const statusTotals = {};
for (const endpoint of Object.values(target.endpoints)) for (const [status, count] of Object.entries(endpoint.statuses)) statusTotals[status] = (statusTotals[status] || 0) + count;
const ms = value => value == null ? 'n/a' : `${(value / 1000).toFixed(2)} s`;
const pct = value => `${(value * 100).toFixed(2)}%`;
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(target.startedAt));
const time = value => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false });
const lines = [
  `# Dashboard load test and capacity analysis — ${date}`,
  '',
  target.pass
    ? '**The 200-session dev dashboard test met every selected acceptance target.** This is a tested lower bound for the workload below; maximum capacity and hardware headroom remain unmeasured.'
    : '**The 200-session dev dashboard test did not meet every selected acceptance target.** Successful HTTP responses alone do not establish acceptable dashboard capacity.',
  '',
  `Executed against https://dev.routeeye.io/dashboard and its API at https://dev-api.routeeye.io/api. The test exercised API traffic derived from the dashboard code; it did not launch 200 browsers. Final series: ${time(runs[0].startedAt)} to ${time(recovery.finishedAt)} IST.`,
  '',
  '## Environment and scope',
  '',
  '- Branch: `test/dashboard-load-200`, created from fetched `origin/dev` in separate frontend/backend worktrees. Original working directories and existing changes were preserved.',
  '- Inspected frontend commit: `6d4af4de9a524c67cfae8c816d15040e2f5871b8`; backend commit: `87cc375631e0a5235af3a710b80a184da2e303ad`. The deployed server commit was not independently verified.',
  `- Organization ${target.organizationId}: ${target.counts.vehicles} vehicles, ${target.counts.routes} routes, ${target.counts.stops} stops, ${target.devices} device IDs. One supplied account was reused across independent virtual sessions. No 200-user account population was created.`,
  '- The test issued GET requests for dashboard data and normal login POST requests. Login/session/audit effects and report-cache/SSE lifecycle effects occurred. No delete or business-data mutation requests were issued, and existing application source files were not edited.',
  '- k6 v2.4.0 for REST requests, Node.js for the matching persistent SSE connections. k6 Windows download SHA256: `aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3`.',
  '',
  '## Workload and acceptance targets',
  '',
  'Each user opens the fleet dashboard on Today, starts map and report request branches in parallel, and refreshes every 60 seconds. Startup makes 25 GET requests per user for this 13-device fleet; each refresh makes 11. Each session also holds one SSE connection subscribed to all 13 devices. The 200-user plateau ran for 305 seconds, followed by up to 35 seconds to finish in-flight work.',
  '',
  'Targets were selected before the capacity runs: HTTP failures <1%, valid payloads >99%, ordinary-read p95 <1 second, report p95 <5 seconds, simulated complete API-cycle p95 <8 seconds, and every SSE connection confirmed and maintained without unexpected disconnects. Cycle time is a protocol-workload measure, not browser paint time. Empty location history is an accepted API `null` response and is counted separately.',
  '',
  'HTTP request timeout: 30 seconds. SSE handshake timeout: 15 seconds; unsuccessful streams are recorded without automatic retry. Thus stream failures describe this connection deadline and startup pattern, not a proven hard server connection limit. API duration is k6 send/wait/receive time; cycle time also includes connection setup and workflow sequencing.',
  '',
  '| Concurrent sessions | Plateau | GET requests | HTTP errors | API p95 | Initial cycle p95 | Refresh cycle p95 | Streams held | All targets |',
  '|---:|---:|---:|---:|---:|---:|---:|---:|:---|',
  ...runs.map(r => `| ${r.users}${r.recovery ? ' (recovery)' : ''} | ${r.requestedSeconds}s | ${r.requests} | ${pct(r.failureRate)} | ${ms(r.overallLatencyMs['p(95)'])} | ${ms(r.cycleMs.initial.p95)} | ${ms(r.cycleMs.refresh.p95)} | ${r.streams.activeAtEnd}/${r.users} | ${r.pass ? 'PASS' : 'FAIL'} |`),
  '',
  '## 200-session endpoint results',
  '',
  '| Endpoint group | Requests | p50 | p95 | p99 | Maximum | HTTP failures | Invalid payloads |',
  '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...Object.entries(target.endpoints).sort((a, b) => b[1].p95 - a[1].p95).map(([name, e]) => `| ${name} | ${e.count} | ${ms(e.p50)} | ${ms(e.p95)} | ${ms(e.p99)} | ${ms(e.max)} | ${e.failed} | ${e.invalid} |`),
  '',
  target.thresholdsFailed.length ? `Failed targets: ${target.thresholdsFailed.map(t => `\`${t}\``).join('; ')}.` : 'All configured k6 thresholds passed.',
  '',
  `Response status totals: ${Object.entries(statusTotals).map(([status, count]) => `${status === '0' ? 'no HTTP response (status 0)' : `HTTP ${status}`}: ${count}`).join('; ')}. Raw timeout/error details are in the local k6 log.`,
  '',
  '## Capacity interpretation',
  '',
  `${maxPassed === 1 ? 'Only the single-session recovery check met all targets in the final series. Levels 2 through 24 were not tested, so this does not establish a maximum capacity of one user.' : `The highest tested level meeting all targets was ${maxPassed == null ? '**none**' : `**${maxPassed} concurrent sessions**`}.`} ${target.pass ? 'The requested 200-session workload passed, but no higher levels were tested.' : 'The requested 200-session workload was executed, but should not be declared supported under these targets.'} Lower-level runs are short probes, so the exact capacity boundary requires repeated, finer-grained levels around the first consistent failure.`,
  '',
  `At 200 users the expected ongoing read rate is 200 × 11 / 60 = **36.7 requests/second**, with a target of 200 open streams and an initial 5,000-request burst. Observed peak completed traffic was **${target.peakCompletedRequestsPerSecond} requests in one second**; observed completion rate after the first 60 seconds was **${target.steadyCompletedRequestsPerSecond.toFixed(1)} requests/second**. This closed-user workload naturally waits between refreshes; slow cycles can reduce achieved traffic. 200 active sessions do not mean 200 continuously in-flight HTTP requests.`,
  '',
  `Requests finishing in the first 60 seconds: ${target.timeWindowCounts.initial.requests}, including ${target.timeWindowCounts.initial.failed} failures; p95 ${ms(target.timeWindowLatencyMs.initial.p95)}. Requests finishing after 60 seconds and within the requested plateau: ${target.timeWindowCounts.refresh.requests}, including ${target.timeWindowCounts.refresh.failed} failures; p95 ${ms(target.timeWindowLatencyMs.refresh.p95)}. A further ${target.timeWindowCounts.grace.requests} requests finished during graceful stop and are included in overall results, but excluded from the plateau completion-rate calculation.`,
  '',
  `${target.streams.confirmed} of ${target.users} requested streams confirmed subscriptions; ${target.streams.activeAtEnd} remained connected at test end, with ${target.streams.unexpectedDisconnects} unexpected disconnects and ${target.streams.errors} errors. ${target.streams.telemetryEvents} non-handshake/non-heartbeat events were observed. ${target.streams.sourceTimestampSamples ? `${target.streams.sourceTimestampSamples} events included an explicit source timestamp recognized by the sampler.` : 'No recognized source timestamp samples were available, so GPS freshness and end-to-end delivery latency were not established.'}`,
  '',
  `Latest-location availability: ${target.locationAvailability ? pct(target.locationAvailability.rate) : 'not sampled'} of initial location responses contained a position. Missing history is a dataset limitation, not an HTTP-capacity failure.`,
  '',
  '| Report | Minimum returned rows | Maximum returned rows | Samples |',
  '|---|---:|---:|---:|',
  ...Object.entries(target.reportRowCounts).map(([name, s]) => `| ${name} | ${s.min} | ${s.max} | ${s.count} |`),
  '',
  'Report-row statistics and the single-organization fleet size limit how far these results generalize. Small or empty event reports do not exercise the cost of a busy production day or larger historical ranges.',
  '',
  '## Investigation priorities',
  '',
  'The endpoint measurements identify where to investigate; no server-side CPU, memory, worker-queue, MySQL or Redis metrics were available to prove a resource bottleneck or estimate hardware headroom.',
  '',
  '1. Correlate slow endpoint windows with MySQL pool wait time, slow queries, Node event-loop delay and server CPU. Read-only fleet endpoints still authenticate each request through a Prisma user/role lookup in `middleware/authentication.js`.',
  '2. Profile fleet response size and nested relation loading. `services/RouteServices.js:getRoutesByOrganizationService` includes coordinates, vehicles/drivers, schedules and organization, then loads stop-name mappings. Evaluate a smaller dashboard-specific projection or tenant-scoped caching after measuring query cost.',
  '3. Profile alert counts. `services/AlertServices.js:getAlertCountsByOrganizationService` performs four sequential count/grouping queries. Consider a consolidated aggregate and suitable indexes or a short-lived tenant/date-scoped cache once execution plans are available.',
  '4. Resolve repeated comparison-report refreshes in the frontend if they are unnecessary: `Dashboard.jsx` calls them after every tick, and `reportRequestCache.js` expires even historical entries after 15 seconds. At 200 users these account for 400 GETs/minute. No behavior was changed as part of this measurement task.',
  '5. Repeat with distinct users/organizations, realistic busy-day telemetry and larger fleets, then run a longer soak. Measure browser responsiveness separately with a small number of browser sessions while API load is present.',
  '',
  'These are source-based investigation candidates, not measured root causes. Shared report caches were left intact, and unrelated dev activity was not isolated.',
  '',
  '## Reproduction and evidence',
  '',
  'See [test instructions](../test/load/README.md). Run `node test/load/series.cjs` after the smoke check, then `node test/load/analyze.cjs` and `node test/load/build-report.cjs`. Credentials/tokens and raw results are gitignored. The adjacent JSON file contains sanitized aggregate evidence for the final series; raw `summary.json`, `metrics.ndjson`, `run.json` and logs remain locally under `test/load/results/`.',
  '',
  'Calibration results were retained locally but excluded from the table: an initial location-shape check rejected accepted `null` values, and an earlier workload serialized map/report startup. The final series uses the corrected parallel model and response semantics throughout.',
  '',
  'Excluded: 200 real browsers, login throughput, Google Maps/Firestore/notification/chat capacity, multi-tenant isolation, device-ingestion load, long date ranges, long-term leaks, maximum capacity and server resource headroom.',
  '',
];
const doc = path.resolve(root, '../../docs'); fs.mkdirSync(doc, { recursive: true });
fs.writeFileSync(path.join(doc, `dashboard-load-test-${date}.md`), lines.join('\n'));
fs.writeFileSync(path.join(doc, `dashboard-load-test-${date}.json`), JSON.stringify({ target: 'https://dev-api.routeeye.io/api', branch: 'test/dashboard-load-200', runs }, null, 2));
console.log(`Wrote docs/dashboard-load-test-${date}.md and .json`);
