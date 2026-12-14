const { test, expect } = require('@playwright/test');
const { LoginPage } = require('./pages/login.page.cjs');
const { credentials } = require('./support/credentials.cjs');

test('dev user can sign in and see dashboard vehicle metrics', async ({ page }) => {
  const account = credentials();
  await new LoginPage(page).signIn(account);
  const running = page.getByRole('main').getByRole('button', { name: /Vehicles Running/i });
  await expect(running).toBeVisible({ timeout: 20_000 });
  await expect(running).toContainText(/\d+\s*\/\s*\d+/, { timeout: 20_000 });
  await expect(page.locator('#password')).toHaveCount(0);
});
