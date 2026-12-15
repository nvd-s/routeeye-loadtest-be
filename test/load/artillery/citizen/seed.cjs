// Explicit fixture provisioning: create-only; never updates/deletes pre-existing citizens.
const fs = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../../../../Multitenant_Vehicle_Tracking_System_BackEnd');
require(path.join(backend, 'node_modules/dotenv')).config({ path: path.join(backend, '.env'), quiet: true });
const { PrismaClient } = require(path.join(backend, 'node_modules/@prisma/client'));
const { signCitizenToken } = require(path.join(backend, 'services/citizen/citizenToken'));
const { boundaryOf } = require(path.join(backend, 'services/citizen/siteBoundary'));
const prisma = new PrismaClient();
const local = path.resolve(__dirname, '../../.local');
async function seed() {
  const session = JSON.parse(fs.readFileSync(path.join(local, 'session.json')));
  if (session.baseURL !== 'https://dev-api.routeeye.io/api') throw new Error('Only dev fixtures are permitted');
  const dbName = new URL(process.env.DATABASE_URL).pathname.slice(1);
  const sites = await prisma.site.findMany({ where: { organizationId: session.organizationId, isDeleted: false, deletedAt: null }, include: { sitCoordinates: { where: { deletedAt: null }, orderBy: { order: 'asc' } } } });
  const response = await fetch(`${session.baseURL}/site/organization?organizationId=${session.organizationId}`, { headers: { Authorization: `Bearer ${session.token}` }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Cannot verify dev organization');
  const apiSites = await response.json();
  if (!Array.isArray(apiSites) || !sites.length || sites.some(s => !apiSites.some(a => a.id === s.id && a.name === s.name))) throw new Error('Database/API site fingerprint differs; refusing to seed');
  console.log(JSON.stringify({ database: dbName, matchingDevSites: sites.length, inspectOnly: process.argv.includes('--inspect') }));
  if (process.argv.includes('--inspect')) return;
  if (!process.argv.includes('--create') || dbName !== 'irisidea') throw new Error('Use --create only for the verified irisidea dev database');
  let point;
  for (const site of sites) {
    const rows = site.sitCoordinates, boundary = boundaryOf(site);
    if (!boundary || !rows.length) continue;
    const candidates = [
      { latitude: rows.reduce((n, p) => n + Number(p.latitude), 0) / rows.length, longitude: rows.reduce((n, p) => n + Number(p.longitude), 0) / rows.length },
      ...rows.map(p => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) })),
    ];
    point = candidates.find(p => boundary.contains(p.latitude, p.longitude));
    if (point) break;
  }
  if (!point) throw new Error('No verified address point inside a dev ward');
  const runId = `citizen-load-${Date.now()}`;
  const config = { runId, fixtureSource: 'create-only dev database seed; server citizen-token signer', accounts: [] };
  const filename = path.join(local, 'citizen-fixtures.json');
  if (fs.existsSync(filename)) throw new Error('Fixture file already exists. Reuse those fixtures; do not overwrite their audit trail.');
  const save = () => fs.writeFileSync(filename, JSON.stringify(config, null, 2));
  save();
  const types = await prisma.$queryRawUnsafe("SHOW COLUMNS FROM CitizenNotification LIKE 'type'");
  const enumText = String(types[0]?.Type || '');
  const type = enumText.match(/'([^']+)'/)?.[1];
  if (!type) throw new Error('Cannot resolve notification fixture type');
  for (let i = 0; i < 50; i++) {
    const citizen = await prisma.citizen.create({ data: { googleSub: `${runId}-${i}`, email: `${runId}-${i}@example.invalid`, firstName: 'LoadTest', lastName: `${runId}-${i}` } });
    const row = { citizenId: citizen.id, token: signCitizenToken(citizen), disposable: true,
      mapStop: { line1: `LOADTEST ${runId}`, city: 'LoadTest', pincode: '500050', ...point, label: 'OTHER' } };
    config.accounts.push(row); save();
    const verify = await fetch(`${session.baseURL}/citizen/me`, { headers: { Authorization: `Bearer ${row.token}` }, signal: AbortSignal.timeout(30000) });
    const body = await verify.json();
    if (verify.status !== 200 || body.id !== citizen.id || body.email !== citizen.email) throw new Error('Seeded identity did not validate on dev API. Stopping before creating more fixtures.');
    const notification = await prisma.citizenNotification.create({ data: { citizenId: citizen.id, type, title: runId, body: 'Load test notification; no push delivery', dedupeKey: `${runId}-${i}` } });
    row.notificationId = notification.id; save();
    console.log(JSON.stringify({ createdTestCitizens: i + 1, authenticatedOnDev: true }));
  }
  console.log('Created 50 isolated dev citizens and inbox fixtures. Existing data was not changed. No accounts were deleted.');
}
seed().catch(error => { console.error(error.code ? `Fixture provisioning failed (${error.code}); inspect local configuration.` : error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
