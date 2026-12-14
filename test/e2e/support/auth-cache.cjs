const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// The config sets this once in the runner; replacement workers inherit it.
const root = path.resolve(__dirname, '../../load/.local/auth');
function cacheFile() {
  const id = process.env.ROUTEEYE_E2E_SESSION;
  if (!id || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Missing runner session ID');
  return path.join(root, `${id}.json`);
}
function accountKey(email) {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}
function readCached(file, key, now = Date.now()) {
  let entry;
  try { entry = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return; throw error; }
  if (entry.key !== key || entry.expiresAt <= now) return;
  if (entry.failed) throw new Error('Dev login failed earlier in this run. Retry after 30 seconds or restart the runner; see the first login failure.');
  if (!entry.identity?.token || !entry.identity?.user?.id || !entry.identity?.user?.organizationId || !entry.identity?.storage) return;
  return entry.identity;
}
function writeCached(file, key, identity, now = Date.now()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Never retain credentials. A failed login briefly opens a circuit so every
  // subsequent test does not spend another full login timeout during an outage.
  const expiresAt = identity ? now + 10 * 60_000 : now + 30_000;
  fs.writeFileSync(file, JSON.stringify({ key, expiresAt, failed: !identity, identity }), { mode: 0o600 });
}
async function teardown() { fs.rmSync(cacheFile(), { force: true }); }
module.exports = { cacheFile, accountKey, readCached, writeCached, teardown };
