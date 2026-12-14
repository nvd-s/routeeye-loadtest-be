const { expect } = require('@playwright/test');
// Browser contract tests may read dev data, but never persist account/settings changes.
async function isolateWrites(page) {
  const writes = [];
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === 'da.routeeye.io' && /refresh/i.test(url.pathname)) {
      return route.fulfill({ status: 401, json: { error: 'Automation expired refresh token' } });
    }
    if (url.hostname === 'dev-api.routeeye.io' && /^(POST|PUT|PATCH|DELETE)$/.test(req.method())) {
      writes.push({ method: req.method(), path: url.pathname, data: req.postDataJSON() });
      return route.fulfill({ status: 409, json: { error: 'Automation blocked unexpected write' } });
    }
    return route.fallback();
  });
  return writes;
}

async function profile(page, { mock = false } = {}) {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  if (mock) {
    const identity = await page.evaluate(() => JSON.parse(localStorage.getItem('userState')).user);
    await page.route(new RegExp(`/api/user/${identity.id}(?:\\?.*)?$`), route => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({ json: { user: { ...identity, userName: identity.userName || 'automation-profile', Document: [], labels: [] } } });
    });
  }
  await page.locator('.dh-profile .dh-image').click();
  await page.locator('.profile-popup').getByText('My Profile', { exact: true }).click();
  await page.locator('input[name="fullName"]').waitFor();
  await expect(page.locator('input[name="fullName"]')).not.toHaveValue('');
}

module.exports = { isolateWrites, profile };
