const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { accountKey, readCached, writeCached } = require('../e2e/support/auth-cache.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'routeeye-auth-test-'));
  t.after(() => {
    fs.rmSync(path.join(dir, 'session.json'), { force: true });
    fs.rmdirSync(dir);
  });
  return path.join(dir, 'session.json');
}
const identity = { token: 'test-token', user: { id: 1, organizationId: 6 }, storage: { cookies: [], origins: [] } };

test('replacement workers reuse only this account\'s unexpired session', t => {
  const file = fixture(t);
  const key = accountKey('test@example.invalid');
  writeCached(file, key, identity, 1000);
  assert.deepEqual(readCached(file, key, 2000), identity);
  assert.equal(readCached(file, accountKey('different@example.invalid'), 2000), undefined);
  assert.equal(readCached(file, key, 601_000), undefined);
});

test('a login outage fails fast briefly, then permits a fresh attempt', t => {
  const file = fixture(t);
  const key = accountKey('test@example.invalid');
  writeCached(file, key, null, 1000);
  assert.throws(() => readCached(file, key, 2000), /login failed earlier/);
  assert.equal(readCached(file, key, 31_000), undefined);
  writeCached(file, key, identity, 32_000);
  assert.deepEqual(readCached(file, key, 33_000), identity);
});

test('missing, truncated and incomplete sessions require authentication', t => {
  const file = fixture(t);
  assert.equal(readCached(file, 'key'), undefined);
  fs.writeFileSync(file, '{');
  assert.equal(readCached(file, 'key'), undefined);
  fs.writeFileSync(file, JSON.stringify({ key: 'key', expiresAt: Date.now() + 60_000, identity: { token: 'test-token' } }));
  assert.equal(readCached(file, 'key'), undefined);
});
