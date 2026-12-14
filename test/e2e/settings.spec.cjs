const { test, expect } = require('./support/crud.cjs');
const { isolateWrites } = require('./support/module-safety.cjs');
const loads = new WeakMap();

test.beforeEach(async ({ page, devAuth }) => {
  const stored = devAuth.storage.origins.find(origin => origin.origin === 'https://dev.routeeye.io')?.localStorage.find(item => item.name === 'appSettings')?.value;
  const baseline = { ...(stored ? JSON.parse(stored) : {}), id: 987654321, chatDisplayName: 'PW Baseline Chat', defaultLanguage: 'en', multilingualLanguages: ['en'], trackingPageLanguages: ['en'] };
  const state = { completed: 0 };
  loads.set(page, state);
  await page.route(/\/api\/appSettings\/organization(?:\?.*)?$/, async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ json: baseline });
    state.completed++;
  });
});

async function openSettings(page) {
  const state = loads.get(page);
  const previous = state.completed;
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  // The provider and settings page each load preferences. Wait for both so
  // their initial mapping cannot overwrite the user's subsequent edit.
  await expect.poll(() => state.completed).toBeGreaterThanOrEqual(previous + 2);
  await expect(page.locator('input[name="chatDisplayName"]')).toHaveValue('PW Baseline Chat');
}

test('settings: chat name beyond maximum length is rejected @modules @settings @negative', async ({ page }) => {
  const writes = await isolateWrites(page);
  await openSettings(page);
  const field = page.locator('input[name="chatDisplayName"]');
  await expect(field).toHaveValue('PW Baseline Chat');
  await field.fill('x'.repeat(61));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Organization chat name must be 60 characters or fewer', { exact: true })).toBeVisible();
  expect(writes.filter(w => /appSettings/.test(w.path))).toHaveLength(0);
});

test('settings: available tabs render and maintain selection @modules @settings @navigation', async ({ page }) => {
  const writes = await isolateWrites(page);
  await openSettings(page);
  await expect(page.getByRole('tab', { name: 'Application', exact: true })).toBeVisible();
  const tabs = page.getByRole('tab');
  const count = await tabs.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    const tab = tabs.nth(index);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
  }
  expect(writes.filter(w => /appSettings/.test(w.path))).toHaveLength(0);
});

test('settings: cancel discards organization chat name @modules @settings @positive', async ({ page }) => {
  const writes = await isolateWrites(page);
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await openSettings(page);
  const field = page.locator('input[name="chatDisplayName"]');
  await expect(field).toHaveValue('PW Baseline Chat');
  const original = await field.inputValue();
  await field.fill('PW Cancelled chat');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openSettings(page);
  await expect(field).toHaveValue(original);
  expect(writes.filter(w => /appSettings/.test(w.path))).toHaveLength(0);
});

for (const status of [200, 403, 409, 500, 504, 'offline']) {
  test(`settings: save response ${status} @modules @settings @mocked`, async ({ page }) => {
    await isolateWrites(page);
    const requests = [];
    await page.route('**/api/appSettings', async route => {
      if (!['POST', 'PUT'].includes(route.request().method())) return route.fallback();
      const data = route.request().postDataJSON();
      requests.push(data);
      if (status === 'offline') return route.abort('failed');
      return route.fulfill({ status, json: status === 200 ? data : { error: `Automation settings ${status}` } });
    });
    await openSettings(page);
    const field = page.locator('input[name="chatDisplayName"]');
    await expect(field).toHaveValue('PW Baseline Chat');
    await field.fill('PW Mocked organization chat');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0].chatDisplayName).toBe('PW Mocked organization chat');
    if (status === 403) {
      await expect(page.locator('#email')).toBeVisible();
    } else if (status !== 200) {
      await expect(field).toHaveValue('PW Mocked organization chat');
      await expect(save).toBeEnabled();
      await expect(page.getByText('Failed to save settings', { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText('Settings saved successfully!', { exact: true })).toBeVisible();
    }
  });
}
