const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const root = __dirname;
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const i = (sorted.length - 1) * p;
  return sorted[Math.floor(i)] + (sorted[Math.ceil(i)] - sorted[Math.floor(i)]) * (i % 1);
}
const stats = values => ({ count: values.length, min: values.length ? Math.min(...values) : null, p50: percentile(values, .5), p95: percentile(values, .95), p99: percentile(values, .99), max: values.length ? Math.max(...values) : null });
async function analyze(directory) {
  const run = JSON.parse(fs.readFileSync(path.join(directory, 'run.json')));
  const summary = JSON.parse(fs.readFileSync(path.join(directory, 'summary.json')));
  const endpoints = {}, cycles = { initial: [], refresh: [] }, seconds = {}, rowCounts = {},
    phase = { initial: { requests: 0, failed: 0 }, refresh: { requests: 0, failed: 0 }, grace: { requests: 0, failed: 0 } },
    windowDuration = { initial: [], refresh: [], grace: [] };
  const lines = readline.createInterface({ input: fs.createReadStream(path.join(directory, 'metrics.ndjson')), crlfDelay: Infinity });
  const start = Date.parse(run.startedAt);
  for await (const line of lines) {
    if (!line) continue;
    const point = JSON.parse(line);
    if (point.type !== 'Point') continue;
    const { value, tags = {}, time } = point.data;
    const elapsed = (Date.parse(time) - start) / 1000;
    if (point.metric === 'http_req_duration') {
      const entry = endpoints[tags.name] ||= { duration: [], failed: 0, invalid: 0, statuses: {} };
      entry.duration.push(value);
      windowDuration[elapsed < 60 ? 'initial' : elapsed <= run.requestedSeconds ? 'refresh' : 'grace'].push(value);
      entry.statuses[tags.status] = (entry.statuses[tags.status] || 0) + 1;
      const bucket = Math.floor(elapsed);
      seconds[bucket] = (seconds[bucket] || 0) + 1;
    }
    if (point.metric === 'http_req_failed') {
      const entry = endpoints[tags.name] ||= { duration: [], failed: 0, invalid: 0, statuses: {} };
      entry.failed += value;
      const group = elapsed < 60 ? phase.initial : elapsed <= run.requestedSeconds ? phase.refresh : phase.grace;
      group.requests++; group.failed += value;
    }
    if (point.metric === 'payload_valid' && value === 0) endpoints[tags.name].invalid++;
    if (point.metric === 'dashboard_cycle_ms') cycles[tags.phase]?.push(value);
    if (point.metric === 'report_row_count') (rowCounts[tags.name] ||= []).push(value);
  }
  const thresholdsFailed = Object.entries(summary.metrics).flatMap(([name, metric]) => Object.entries(metric.thresholds || {}).filter(([, t]) => !t.ok).map(([test]) => `${name}: ${test}`));
  const streams = run.streams;
  const ssePass = streams.opened === run.users && streams.connectedMessages === run.users && streams.activeAtEnd === run.users && streams.errors === 0 && streams.unexpectedDisconnects === 0;
  const result = { directory: path.basename(directory), ...run, thresholdsFailed, ssePass,
    modelVersion: summary.modelVersion || 'sequential-calibration-v1',
    pass: run.k6ExitCode === 0 && thresholdsFailed.length === 0 && ssePass,
    requests: summary.metrics.http_reqs.values.count,
    failureRate: summary.metrics.http_req_failed.values.rate,
    invalidPayloadRate: 1 - summary.metrics.payload_valid.values.rate,
    overallLatencyMs: summary.metrics.http_req_duration.values,
    cycleMs: { initial: stats(cycles.initial), refresh: stats(cycles.refresh) },
    endpoints: Object.fromEntries(Object.entries(endpoints).map(([name, e]) => [name, { ...stats(e.duration), failed: e.failed, invalid: e.invalid, statuses: e.statuses }])),
    peakCompletedRequestsPerSecond: Math.max(...Object.values(seconds)),
    steadyCompletedRequestsPerSecond: phase.refresh.requests / Math.max(1, run.requestedSeconds - 60),
    timeWindowCounts: phase,
    timeWindowLatencyMs: Object.fromEntries(Object.entries(windowDuration).map(([key, values]) => [key, stats(values)])),
    sseHandshakeMs: stats(streams.handshakeMs),
    reportRowCounts: Object.fromEntries(Object.entries(rowCounts).map(([name, values]) => [name, stats(values)])),
    locationAvailability: summary.metrics.location_present?.values || null,
  };
  fs.writeFileSync(path.join(directory, 'analysis.json'), JSON.stringify(result, null, 2));
  return result;
}
async function main() {
  const results = [];
  for (const name of fs.readdirSync(path.join(root, 'results'))) {
    const dir = path.join(root, 'results', name);
    if (fs.existsSync(path.join(dir, 'run.json')) && fs.existsSync(path.join(dir, 'summary.json'))) results.push(await analyze(dir));
  }
  results.sort((a, b) => a.users - b.users || a.startedAt.localeCompare(b.startedAt));
  fs.writeFileSync(path.join(root, 'results', 'capacity.json'), JSON.stringify(results, null, 2));
  console.table(results.map(r => ({ users: r.users, pass: r.pass, requests: r.requests, failurePct: (r.failureRate * 100).toFixed(2), apiP95ms: r.overallLatencyMs['p(95)']?.toFixed(1), initialCycleP95ms: r.cycleMs.initial.p95?.toFixed(1), refreshCycleP95ms: r.cycleMs.refresh.p95?.toFixed(1), streams: `${r.streams.activeAtEnd}/${r.users}`, peakRps: r.peakCompletedRequestsPerSecond })));
  for (const r of results) if (r.thresholdsFailed.length) console.log(`${r.directory}: ${r.thresholdsFailed.join('; ')}`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
