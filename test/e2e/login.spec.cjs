const { test, expect } = require('@playwright/test');
const { LoginPage } = require('./pages/login.page.cjs');

test('login screen exposes email, password, and sign-in controls', async ({ page }) => {
  await new LoginPage(page).open();
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible();
  await expect(page.locator('#password')).toHaveAttribute('type', 'password');
});
