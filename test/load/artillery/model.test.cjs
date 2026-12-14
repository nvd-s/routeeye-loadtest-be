const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('./model.cjs');
const { valid, validate } = require('./processor.cjs');
const session = { baseURL: 'https://dev-api.routeeye.io/api', deviceIds: ['a', 'b'], organizationId: 'fixture' };
test('50 arrivals create 50 persistent sessions with two refreshes', () => {
  const spec = build(session);
  assert.deepEqual(spec.config.phases, [{ duration: 1, arrivalCount: 50, maxVusers: 50, name: '50 persistent dashboard users' }]);
  assert.equal(spec.scenarios[0].flow.at(-1).count, 2);
  assert.equal(spec.scenarios[0].afterScenario, 'endSession');
  assert(!JSON.stringify(spec).includes('Bearer'));
  assert.throws(() => build({ ...session, baseURL: 'https://other.example' }));
  assert.throws(() => build(session, 0));
});
test('payload checks reject error bodies and accept empty valid data', () => {
  assert.equal(Boolean(valid('runtime', { error: 'failure' }, [])), false);
  assert.equal(Boolean(valid('runtime', { data: [], success: false }, [])), false);
  assert.equal(valid('runtime', { data: [] }, []), true);
  assert.equal(valid('latest_location', null, []), true);
  assert.equal(Boolean(valid('directions', { directions: {} }, ['missing'])), false);
  const metrics = [];
  validate({ name: 'runtime' }, { statusCode: 500, body: '{}', timings: { phases: { total: 42 } } }, { vars: { session } }, { emit: (...args) => metrics.push(args) }, () => {});
  assert(metrics.some(m => m[1] === 'routeeye.payload_invalid'));
  assert(metrics.some(m => m[1] === 'routeeye.report_ms' && m[2] === 42));
});
