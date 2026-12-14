const { expect } = require('@playwright/test');

class LoginPage {
  constructor(page) { this.page = page; }
  async open() {
    await this.page.goto('/login', { waitUntil: 'domcontentloaded' });
    await expect(this.page.locator('#email')).toBeVisible();
    await expect(this.page.locator('#password')).toBeVisible();
  }
  async signIn({ email, password }) {
    await this.open();
    await this.page.locator('#email').fill(email);
    await this.page.locator('#password').fill(password);
    const [response] = await Promise.all([
      this.page.waitForResponse(response => new URL(response.url()).hostname === 'da.routeeye.io' &&
        new URL(response.url()).pathname === '/auth/login' && response.request().method() === 'POST', { timeout: 20_000 }),
      this.page.getByRole('button', { name: /^sign in$/i }).click(),
    ]);
    expect(response.ok(), `Dev login: HTTP ${response.status()}`).toBeTruthy();
    await expect(this.page).toHaveURL(/\/dashboard(?:[/?#]|$)/, { timeout: 15_000 });
  }
}

module.exports = { LoginPage };
