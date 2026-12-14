const assert = require('node:assert/strict');
const base = `http://127.0.0.1:${process.env.LOAD_UI_PORT || 4178}`;
async function main() {
  const response = await fetch(`${base}/api/state`);
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.config.maxUsers, 200);
  assert.equal(state.config.target, 'https://dev-api.routeeye.io/api');
  assert(!JSON.stringify(state).includes('Bearer '));
  assert(state.history.length > 0, 'Expected saved load-test results');
  const saved = state.history.find(run => run.users === 200);
  assert(saved);
  const result = await fetch(`${base}/api/run?id=${encodeURIComponent(saved.id)}`).then(r => r.json());
  assert.equal(result.requests, 16000);
  assert.equal(result.status, 'failed');
  assert(result.live.timeline.length > 0);
  assert.equal(result.live.requests, result.requests);
  assert(result.live.endpoints.length > 0);
  const post = (data, headers) => fetch(`${base}/api/start`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
  assert.equal((await post({ users: 1, seconds: 65 }, {})).status, 403, 'No control token must be rejected');
  assert.equal((await post({ users: 1, seconds: 65 }, { Origin: 'https://example.com', 'X-Load-Control': state.token })).status, 403, 'Foreign origin must be rejected');
  for (const values of [{ users: 0, seconds: 65 }, { users: 201, seconds: 65 }, { users: 1.5, seconds: 65 }, { users: 1, seconds: 64 }, { users: 1, seconds: 1801 }]) {
    assert.equal((await post(values, { Origin: base, 'X-Load-Control': state.token })).status, 400);
  }
  assert.equal((await fetch(`${base}/.local/credentials.json`)).status, 404);
  assert.equal((await fetch(`${base}/api/run?id=..%2F.local%2Fsession.json`)).status, 404);
  console.log('Verified saved charts/counts, 200-user history, credential isolation, origin/token checks and user/duration bounds. No load was started.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
