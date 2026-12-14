const { test, expect } = require('./support/crud.cjs');
const { isolateWrites } = require('./support/module-safety.cjs');

async function alerts(page, { empty = false, failure = false } = {}) {
  await isolateWrites(page);
  const row = { id: 987654321, subject: 'PW Isolated Alert', body: 'Automation alert details', type: 'USER', statusFlag: 'UNREAD', isRead: false, isStarred: false, createdAt: new Date().toISOString() };
  const writes = [];
  await page.route('**/api/alert**', async route => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      writes.push({ method: req.method(), data: req.postDataJSON() });
      if (failure) return route.fulfill({ status: 500, json: { error: 'Automation alert failure' } });
      if (req.method() === 'PUT') Object.assign(row, req.postDataJSON(), { isRead: req.postDataJSON().statusFlag === 'READ' });
      if (req.method() === 'PATCH') row.isStarred = req.postDataJSON().isStarred;
      return route.fulfill({ json: row });
    }
    if (p.endsWith('/counts')) return route.fulfill({ json: { total: empty ? 0 : 1, byType: { USER: empty ? 0 : 1, VEHICLE: 0, EXPIRY: 0 } } });
    if (p.endsWith('/starred')) return route.fulfill({ json: row.isStarred ? [row] : [] });
    return route.fulfill({ json: { alerts: empty ? [] : [row], hasMore: false, nextCursor: null, total: empty ? 0 : 1 } });
  });
  await page.goto('/alert', { waitUntil: 'domcontentloaded' });
  return { row, writes };
}

test('alerts: empty inventory renders empty state @modules @alerts @mocked', async ({ page }) => {
  await alerts(page, { empty: true });
  await expect(page.getByText('No alerts found', { exact: true })).toBeVisible();
});

test('alerts: search matches and excludes fixture @modules @alerts @mocked', async ({ page }) => {
  await alerts(page);
  await expect(page.getByText('PW Isolated Alert', { exact: true })).toBeVisible();
  const search = page.getByPlaceholder(/search/i).last();
  await search.fill('no-matching-alert');
  await expect(page.getByText('No alerts found', { exact: true })).toBeVisible();
  await search.fill('PW Isolated');
  await expect(page.getByText('PW Isolated Alert', { exact: true })).toBeVisible();
});

for (const failure of [false, true]) {
  test(`alerts: expanding unread alert ${failure ? 'survives update failure' : 'marks it read'} @modules @alerts @mocked`, async ({ page }) => {
    const state = await alerts(page, { failure });
    await page.getByText('PW Isolated Alert', { exact: true }).click();
    await expect(page.getByText('Automation alert details', { exact: true })).toBeVisible();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0].method).toBe('PUT');
    expect(String(state.writes[0].data.id)).toBe(String(state.row.id));
    expect(state.writes[0].data.statusFlag).toBe('READ');
    if (failure) expect(state.row.isRead).toBe(false);
  });
}

test('alerts: star toggles isolated alert @modules @alerts @mocked', async ({ page }) => {
  const state = await alerts(page);
  // Identify the star by its adjacent MUI icon instead of checkbox order.
  const starControl = page.locator('span.MuiCheckbox-root').filter({ has: page.locator('[data-testid="StarBorderIcon"]') }).first();
  await starControl.click();
  await expect.poll(() => state.writes.filter(w => w.method === 'PATCH').length).toBe(1);
  expect(state.writes.find(w => w.method === 'PATCH').data).toMatchObject({ alertId: state.row.id, isStarred: true });
  await expect(page.locator('[data-testid="StarIcon"]').first()).toBeVisible();
});

for (const failure of [false, true]) {
  test(`alerts: bulk delete ${failure ? 'failure preserves alert' : 'removes selected fixture'} @modules @alerts @mocked`, async ({ page }) => {
    const state = await alerts(page, { failure });
    const rowControls = page.locator('span.MuiCheckbox-root').filter({ has: page.locator('[data-testid="StarBorderIcon"]') }).first().locator('..');
    await rowControls.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /delete/i }).click();
    await expect.poll(() => state.writes.filter(w => w.method === 'DELETE').length).toBe(1);
    const body = state.writes.find(w => w.method === 'DELETE').data;
    expect(String(body.id)).toBe(String(state.row.id));
    if (failure) await expect(page.getByText('PW Isolated Alert', { exact: true })).toBeVisible();
    else await expect(page.getByText('PW Isolated Alert', { exact: true })).toHaveCount(0);
  });
}
