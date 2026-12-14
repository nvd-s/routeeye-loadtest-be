const { test, expect } = require('./support/crud.cjs');
const { isolateWrites } = require('./support/module-safety.cjs');

async function fixture(page, devAuth, { status = 200, recurrence = 'DAILY', weeklyDays = [1], endCondition = 'NO_END', occurrences = 0 } = {}) {
  await isolateWrites(page);
  const date = '2099-01-02';
  const schedule = { id: 987654321, name: 'PW Fixture Schedule', organizationId: devAuth.user.organizationId, routeId: 987654322,
    repitation: recurrence, repeatEvery: 1, weeklyDays, monthlyType: 'DAY', monthlyDay: 1,
    startDate: date, startTime: `${date}T09:00:00+05:30`, endTime: `${date}T10:00:00+05:30`,
    endCondition, occurrences, vehicleIds: [], stopSchedules: [], description: 'Isolated schedule contract fixture' };
  const writes = [];
  let deleted = false;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === 'GET') {
      if (p === '/api/schedule/id') return route.fulfill({ json: schedule });
      if (p === '/api/schedule/organization') return route.fulfill({ json: deleted ? [] : [schedule] });
      if (p === '/api/route/organization') return route.fulfill({ json: [{ id: schedule.routeId, name: 'PW Fixture Route', routeCoordinates: [] }] });
      if (p === '/api/vehicle/organization') return route.fulfill({ json: [] });
      if (p.includes('travel')) return route.fulfill({ json: { segments: [] } });
    }
    if (p === '/api/schedule' && req.method() === 'DELETE') {
      writes.push(req.postDataJSON());
      if (status === 200) deleted = true;
      return route.fulfill({ status, json: status === 200 ? { success: true } : { error: 'Automation delete failure' } });
    }
    if (p === '/api/schedule' && req.method() === 'PUT') {
      writes.push(req.postDataJSON());
      if (status === 'offline') return route.abort('failed');
      if (status === 200) Object.assign(schedule, req.postDataJSON());
      return route.fulfill({ status, json: status === 200 ? schedule : { error: `Automation schedule ${status}` } });
    }
    return route.fallback();
  });
  await page.goto(`/schedule/${schedule.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('input[name="name"]')).toHaveValue(schedule.name);
  return { schedule, writes };
}

test('schedule: cancelling deletion preserves fixture; confirming removes it @modules @schedule @mocked', async ({ page, devAuth }) => {
  const state = await fixture(page, devAuth);
  await page.goto('/schedule', { waitUntil: 'domcontentloaded' });
  const row = () => page.getByRole('row').filter({ has: page.getByText('PW Fixture Schedule', { exact: true }) });
  await row().getByRole('checkbox').check();
  await page.getByRole('button', { name: /delete/i }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(state.writes).toHaveLength(0);
  await page.getByRole('button', { name: /delete/i }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0].scheduleId).toBe(state.schedule.id);
  await expect(row()).toHaveCount(0);
});

for (const [label, options, error] of [
  ['weekly without days', { recurrence: 'WEEKLY', weeklyDays: [] }, 'Select at least one day'],
  ['end date missing', { endCondition: 'BY_DATE' }, 'End date is required'],
  ['zero occurrences', { endCondition: 'AFTER_OCCURRENCES', occurrences: 0 }, 'Occurrences must be at least 1'],
]) {
  test(`schedule: rejects ${label} @modules @schedule @negative @mocked`, async ({ page, devAuth }) => {
    const state = await fixture(page, devAuth, options);
    await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();
    expect(state.writes).toHaveLength(0);
    await expect(page.getByText(error, { exact: true })).toBeVisible();
  });
}

for (const recurrence of ['DAILY', 'WEEKLY', 'MONTHLY', 'ONETIME']) {
  test(`schedule: update ${recurrence} retains recurrence and persists fixture @modules @schedule @mocked`, async ({ page, devAuth }) => {
    const state = await fixture(page, devAuth, { recurrence });
    await page.locator('input[name="name"]').fill('PW Updated Schedule');
    await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0].repitation).toBe(recurrence);
    expect(state.writes[0].name).toBe('PW Updated Schedule');
    await page.goto(`/schedule/${state.schedule.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('input[name="name"]')).toHaveValue('PW Updated Schedule');
  });
}

for (const status of [403, 409, 500, 504, 'offline']) {
  test(`schedule: update failure ${status} keeps form retryable @modules @schedule @negative @mocked`, async ({ page, devAuth }) => {
    const state = await fixture(page, devAuth, { status });
    await page.locator('input[name="name"]').fill('PW Failed Schedule');
    const save = page.getByRole('button', { name: /^(Save|Update)$/ }).last();
    await save.click();
    await expect.poll(() => state.writes.length).toBe(1);
    if (status === 403) await expect(page.locator('#email')).toBeVisible();
    else {
      await expect(page.getByText(status === 'offline' ? /Network Error/ : `Automation schedule ${status}`)).toBeVisible();
      await expect(save).toBeEnabled();
    }
    expect(state.schedule.name).toBe('PW Fixture Schedule');
  });
}
