const { test, expect, request } = require('@playwright/test');

for (const [module, endpoint] of [
  ['alerts', '/alert/organization'], ['alert counts', '/alert/counts'],
  ['starred alerts', '/alert/starred?organizationId=1'], ['schedules', '/schedule/organization'],
  ['schedule detail', '/schedule/id?scheduleId=987654321'],
  ['settings', '/appSettings/organization?organizationId=1'], ['account', '/user/id?id=987654321'],
]) {
  for (const mode of ['anonymous', 'invalid token']) {
    test(`${module}: rejects ${mode} API reads @modules @security @api @negative`, async () => {
      const api = await request.newContext({ timeout: 15_000, extraHTTPHeaders: mode === 'anonymous' ? {} : { Authorization: 'Bearer automation-invalid-token' } });
      try {
        const response = await api.get(`https://dev-api.routeeye.io/api${endpoint}`);
        expect([401, 403], `HTTP ${response.status()} must not disclose module data`).toContain(response.status());
      } finally { await api.dispose(); }
    });
  }
}
