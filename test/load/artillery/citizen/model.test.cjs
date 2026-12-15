const test = require('node:test');
const assert = require('node:assert/strict');
const { build, operations } = require('./model.cjs');
const { valid, request, response } = require('./processor.cjs');
test('citizen lifecycle includes every supplied operation except Google login and deletion', () => {
  const spec = build({ full: true, photo: '/fixture.png' });
  const requests = spec.scenarios[0].flow.filter(step => !step.loop).map(step => Object.values(step)[0]).filter(step => step.name);
  assert.equal(requests.length, operations.length - 2);
  assert.equal(spec.config.phases[0].arrivalCount, 50);
  assert(requests.every(step => step.url.startsWith('/citizen/')));
  assert(!requests.some(step => ['login', 'delete_account'].includes(step.name)));
  assert.throws(() => build({ deleteAccounts: true }), /deletion/);
  assert.equal(requests.find(step => step.name === 'photo_grievance').qs.purpose, 'grievance');
  assert.equal(requests.find(step => step.name === 'photo_collection').qs.purpose, 'collection');
  assert(requests.find(step => step.name === 'schedule').qs.from);
  assert(!JSON.stringify(spec).includes('Bearer'));
});
test('write bodies target newly created records, current dates, and explicit versions', () => {
  const context = { vars: { token: 'fixture', fixture: {}, pickupVersion: 4, runMarker: 'LOADTEST-fixture', tomorrow: '2099-01-02' } };
  const params = { name: 'reschedule_pickup' };
  request(params, context, null, error => assert.equal(error, undefined));
  assert.deepEqual(params.json, { preferredDate: '2099-01-02', preferredSlot: 'AFTERNOON', version: 4 });
  assert.equal(params.headers.Authorization, 'Bearer fixture');
});
test('validators reject wrong ownership references and incorrect write state', () => {
  assert.equal(valid('collected', { id: 9, status: 'COLLECTED' }, { collectionId: 8 }), false);
  assert.equal(valid('pickup', { id: 9, ticketNo: 'SP-9' }, { pickupId: 8 }), false);
  assert.equal(valid('cancel_pickup', { id: 9, ticketNo: 'SP-9', status: 'PENDING' }, { pickupId: 9 }), false);
  assert.equal(valid('alarm_off', { alarmEnabled: true, alertLeadMinutes: 30 }, {}), false);
  assert.equal(valid('profile', { error: 'bad', id: 1 }, {}), false);
});
test('bad responses fail the VU instead of continuing with missing resource IDs', () => {
  const metrics = [];
  let failure;
  response({ name: 'create_pickup' }, { statusCode: 500, body: '{}' }, { vars: {} }, { emit: (...args) => metrics.push(args) }, error => { failure = error; });
  assert(failure instanceof Error);
  assert(metrics.some(row => row[1] === 'citizen.endpoint_create_pickup_bad'));
});
test('each selected API has its own latency gate so pooled p95 cannot hide a slow endpoint', () => {
  const spec = build({ full: true, photo: '/fixture.png' });
  const thresholds = Object.assign({}, ...spec.config.plugins.ensure.thresholds);
  for (const [name] of operations.filter(([name]) => !['login', 'delete_account'].includes(name))) assert.equal(thresholds[`citizen.${name}_ms.p95`], 1000);
});
test('HTTP 200 is insufficient when saved preferences or upload ownership are wrong', () => {
  const v = { fixture: { citizenId: 60 }, expectedPreferences: { alertLeadMinutes: 30, alertStartTime: '06:00', alarmEnabled: true } };
  assert.equal(valid('alert_time', { alertLeadMinutes: 15, alertStartTime: '07:00', alarmEnabled: true }, v), false);
  assert.equal(valid('preferences', { alertLeadMinutes: 30, alertStartTime: '06:00', alarmEnabled: false }, v), false);
  assert.equal(valid('photo_pickup', { photoUrl: 'citizen-special-pickups/61/test.png', previewUrl: 'https://bucket.example/citizen-special-pickups/61/test.png' }, v), false);
  assert.equal(valid('photo_pickup', { photoUrl: 'citizen-special-pickups/60/test.png', previewUrl: 'https://bucket.example/citizen-special-pickups/60/test.png?signature=fixture' }, v), true);
});
test('created tickets must appear in lists and rescheduling must take effect with a new version', () => {
  const v = { fixture: { citizenId: 60 }, pickupId: 10, complaintId: 20, pickupVersion: 2, runMarker: 'LOADTEST-fixture', tomorrow: '2099-01-02' };
  assert.equal(valid('pickups', [], v), false);
  assert.equal(valid('complaints', [{ id: 21 }], v), false);
  const b = { id: 10, ticketNo: 'SP-10', version: 3, citizen: { id: 60 }, description: v.runMarker, status: 'PENDING', preferredDate: v.tomorrow, preferredSlot: 'AFTERNOON' };
  assert.equal(valid('reschedule_pickup', b, v), true);
  assert.equal(valid('reschedule_pickup', { ...b, preferredSlot: 'MORNING' }, v), false);
  assert.equal(valid('reschedule_pickup', { ...b, version: 2 }, v), false);
  assert.equal(valid('pickup_comment', { ...b, comments: [] }, v), false);
});
