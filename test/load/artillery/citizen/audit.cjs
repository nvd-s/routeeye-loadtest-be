const fs = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../../../../Multitenant_Vehicle_Tracking_System_BackEnd');
require(path.join(backend, 'node_modules/dotenv')).config({ path: path.join(backend, '.env'), quiet: true });
const { PrismaClient } = require(path.join(backend, 'node_modules/@prisma/client'));
const prisma = new PrismaClient();
async function audit() {
  const fixtures = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../.local/citizen-fixtures.json')));
  const directory = path.resolve(process.argv[2]);
  const claims = fs.readdirSync(path.join(directory, 'claims')).map(name => JSON.parse(fs.readFileSync(path.join(directory, 'claims', name))));
  const ids = fixtures.accounts.map(a => a.citizenId);
  const citizens = await prisma.citizen.findMany({ where: { id: { in: ids } }, select: { id: true, googleSub: true, isDeleted: true } });
  if (citizens.length !== ids.length || citizens.some(c => c.isDeleted || !c.googleSub.startsWith(fixtures.runId))) throw new Error('Fixture audit failed: expected intact test accounts');
  const pickups = await prisma.citizenSpecialPickup.findMany({ where: { id: { in: claims.map(c => c.pickupId).filter(Boolean) } }, select: { id: true, citizenId: true, status: true } });
  const complaints = await prisma.citizenGrievance.findMany({ where: { id: { in: claims.map(c => c.complaintId).filter(Boolean) } }, select: { id: true, citizenId: true } });
  const notifications = await prisma.citizenNotification.findMany({ where: { id: { in: claims.map(c => c.notificationId).filter(Boolean) } }, select: { id: true, citizenId: true, readAt: true } });
  const owned = claims.every(c => pickups.some(p => p.id === c.pickupId && p.citizenId === c.citizenId && p.status === 'CANCELLED')
    && complaints.some(p => p.id === c.complaintId && p.citizenId === c.citizenId)
    && notifications.some(p => p.id === c.notificationId && p.citizenId === c.citizenId && p.readAt));
  const result = { testAccountsIntact: citizens.length, deletedTestAccounts: 0, participants: claims.length,
    cancelledOwnPickups: pickups.filter(p => p.status === 'CANCELLED').length, ownComplaints: complaints.length,
    readOwnNotifications: notifications.filter(p => p.readAt).length, uploadedPhotoReferences: claims.reduce((n, c) => n + (c.photos?.length || 0), 0),
    ownershipAndStatePass: owned, retainedAllTestData: true, note: 'Audit checks test fixture ownership/state; it is not a database-wide audit of unrelated concurrent traffic.' };
  fs.writeFileSync(path.join(directory, 'fixture-audit.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  if (!owned) process.exitCode = 1;
}
audit().catch(error => { console.error(error.code ? `Audit failed (${error.code})` : error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
