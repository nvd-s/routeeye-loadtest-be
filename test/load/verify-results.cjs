// Verify that the capacity report is backed by complete, internally consistent runs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const series = JSON.parse(fs.readFileSync(path.join(root, 'results/series.json')));
const analyses = JSON.parse(fs.readFileSync(path.join(root, 'results/capacity.json')));
assert.deepEqual(series.map(s => s.users), [25, 50, 100, 200, 1], 'All target levels and recovery must finish');
for (const stage of series) {
  const dir = path.join(root, 'results', stage.directory);
  const summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json')));
  const analysis = analyses.find(r => r.directory === stage.directory);
  assert(analysis, 'Each stage must be analyzed');
  assert.equal(summary.modelVersion, 'parallel-dashboard-v2');
  assert.equal(summary.metrics.dashboard_sessions_started.values.count, stage.users, 'Every requested VU must actually start');
  assert.equal(Object.values(analysis.endpoints).reduce((n, e) => n + e.count, 0), analysis.requests, 'Endpoint counts must account for all HTTP requests');
  assert.equal(Object.values(analysis.endpoints).reduce((n, e) => n + e.failed, 0), summary.metrics.http_req_failed.values.passes, 'Failure counts must match k6');
  const checked = summary.metrics.payload_valid.values.passes + summary.metrics.payload_valid.values.fails;
  assert.equal(checked, analysis.requests, 'Every completed HTTP request must receive a payload check');
  assert.equal(analysis.streams.requested, stage.users);
  assert(analysis.streams.peakActive <= stage.users);
  assert.equal(analysis.cycleMs.initial.count, stage.users, 'Each VU must complete its startup cycle');
  assert(analysis.cycleMs.refresh.count >= stage.users, 'Each level must include at least one refresh per VU');
  assert.equal(analysis.requestedSeconds, stage.seconds);
  assert.equal(analysis.target, 'https://dev-api.routeeye.io/api');
  console.log(`Verified ${stage.users} VUs: ${analysis.requests} requests, ${analysis.streams.activeAtEnd}/${stage.users} streams at end, measured performance ${analysis.pass ? 'PASS' : 'FAIL'}`);
}
assert.equal(series.find(s => s.users === 200).seconds, 305);
console.log('All final-series results are complete and internally consistent. Performance failures remain recorded.');
