const { test, expect } = require('./support/crud.cjs');

const modules = {
  vehicle: ['/Vehicle', '/api/vehicle/organization'],
  stop: ['/stop', '/api/stop/organization'],
  route: ['/route', '/api/route/organization'],
  user: ['/user', '/api/user/organization/'],
  role: ['/user/role', '/api/role/organization'],
};

for (const [kind, [url, endpoint]] of Object.entries(modules)) {
  test(`${kind}: search, empty results${kind === 'route' ? '' : ', and show-more pagination'} @positive @listing @mocked`, async ({ page }) => {
    const rows = Array.from({ length: 11 }, (_, index) => ({
      id: 1_000_000_000 + index, name: `PW Pagination ${String(index + 1).padStart(2, '0')}`,
      VehicleNumber: `PW${index}`, stopId: `PW${index}`, routeId: `PW${index}`,
      email: `pagination${index}@example.invalid`, userName: `PW${index}`, description: 'Read-only pagination fixture',
      latitude: 12.95 + index / 10000, longitude: 77.55, organizationId: 6,
      status: 'ACTIVE', features: [], routeCoordinates: [], labels: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }));
    // Only the list response is mocked. The deployed app renders, searches, and paginates it.
    await page.route('https://dev-api.routeeye.io/api/**', async route => {
      const request = route.request();
      if (request.method() !== 'GET') return route.fulfill({ status: 400, json: { error: 'Read-only listing test' } });
      const pathname = new URL(request.url()).pathname;
      if (!pathname.startsWith(endpoint)) return route.continue();
      await route.fulfill({ json: ['user', 'role'].includes(kind) ? { [`${kind}s`]: rows } : rows });
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const visibleRows = page.getByRole('row').filter({ hasText: /PW Pagination/ });
    // The route dashboard displays the full filtered list; the other modules use show-more.
    await expect(visibleRows).toHaveCount(kind === 'route' ? 11 : 10);
    if (kind !== 'route') await page.getByRole('button', { name: /show more|load more/i }).click();
    await expect(visibleRows).toHaveCount(11);
    await page.getByPlaceholder(/search/i).fill('PW Pagination 11');
    await expect(visibleRows).toHaveCount(1);
    await expect(visibleRows).toContainText('PW Pagination 11');
    await page.getByPlaceholder(/search/i).fill('PW no matching fixture');
    await expect(visibleRows).toHaveCount(0);
    await page.getByPlaceholder(/search/i).fill('');
    await expect(visibleRows).toHaveCount(kind === 'route' ? 11 : 10);
  });
}
