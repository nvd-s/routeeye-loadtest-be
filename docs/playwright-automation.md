# Browser automation in the shared test repository

All testing code lives in `routeeye-loadtest-be`. The sibling `loadtest-backend` and `loadtest-frontend` directories are full application Git worktrees, retained for application development and source inspection. No application folders need to be moved or copied to run browser tests against the deployed dev site.

| Folder | Purpose |
| --- | --- |
| `test/load/` | k6 API/SSE load tests, capacity analysis, local load console |
| `test/e2e/` | Playwright browser tests |
| `test/e2e/pages/` | Reusable page interactions |
| `test/e2e/support/` | Local test credential loader |
| `docs/` | Test procedures and historical capacity report |

## Run Playwright

Start with `npm.cmd run e2e:smoke` or `run-smoke-tests-ui.cmd`: these select six read-only login/listing checks. They do not run all 189 regression cases. For a bounded broad check, use `npm.cmd run e2e:check` (stop after five failures or 15 minutes). A stopped run reports unexecuted tests and is not a complete regression result. If a time limit interrupts a CRUD test, inspect its private cleanup ledger before removing any exact owned records.

The runner now caches authenticated browser state for ten minutes within the current runner, so Playwright worker replacement after a failing test does not cause another login. The cache is account-specific, ignored by Git, and removed by global teardown. Login failures open a 30-second circuit to avoid repeating the same slow dependency failure for every test. In UI mode, retry after 30 seconds or restart the runner when login recovers. Existing UI processes must be restarted to load the new configuration.

Pages wait for DOM readiness and then assert their controls, instead of waiting for every external map/image to finish loading. Default assertions/actions are 10 seconds, navigation is 20 seconds, API writes are 20 seconds, mutation responses are 30 seconds, and normal tests are 60 seconds (full CRUD is 120 seconds). Inventory reads have at most two 10-second attempts with a 500ms delay; there are no nested transport retries. CRUD teardown has a separate 90-second budget, groups inventories by module, and still verifies deletion. No write requests are retried or converted to passing results when a response hangs.

Performance verification: the six smoke checks passed in **33.4 seconds**, test discovery took **2.6 seconds**, and a two-project probe confirmed that a fresh worker reused authentication without rewriting the login cache (both checks passed in **9.5 seconds**). The three cache unit checks also passed. These are focused measurements, not a timing guarantee for all 189 tests or an unavailable dev service.

Route CRUD passed in **20.5 seconds** and role CRUD passed in **11.7 seconds** during focused verification, with cleanup enabled. An intermediate inventory-read guard was corrected to allow the route dashboard's cached data. The last route recheck was blocked by a dev-login HTTP 502 and stopped in **4.5 seconds**, demonstrating the new immediate login error reporting. The full 189-case regression has not been timed after these changes; existing backend failures remain test failures.

For alerts, schedules, settings, account details, password validation, navigation, and API access checks, double-click `run-module-tests.cmd`. It runs every `@modules` scenario and opens the HTML results, including failures. Double-click `run-module-tests-ui.cmd` to inspect actions and select tests in Playwright UI mode.

CLI equivalents are `npm.cmd run e2e:modules`, `npm.cmd run e2e:modules:ui`, and `npm.cmd run e2e:report`. See [module coverage and release limitations](module-automation.md). These modules read the deployed dev site and intercept mutations; settings and account success cases verify browser behavior with mocked responses, rather than persisting changes to the shared dev organization.

Install dependencies with `npm ci`. Google Chrome must be installed; the configuration uses the installed Chrome channel with Playwright's Chromium project. It does not require downloading a separate browser.

From `C:\Naveed\routeeye\routeeye-loadtest-be`:

```powershell
npm run e2e:list
npm run e2e:ui
```

In UI mode, select a test and run it. Inspect actions, locators, and the page snapshots. It opens the application in a real browser context. UI mode does not provide the load console's concurrent-user slider.

Other commands:

```powershell
npm run e2e
npm run e2e:headed
npm run e2e:report
npm run e2e:codegen
```

The default target is `https://dev.routeeye.io`. `PLAYWRIGHT_BASE_URL` may point to localhost when testing a local frontend. Other remote origins are rejected. The login page uses the observed English dev form selectors; update page objects if the deployed UI changes. The dashboard smoke test expects the account to land directly on `/dashboard` and display the `Vehicles Running` metric button with numeric running/total counts. An account with app selection, MFA, or different permissions needs a corresponding login flow.

## Credentials and artifacts

The dashboard test reads `ROUTEEYE_TEST_EMAIL` and `ROUTEEYE_TEST_PASSWORD` together, or the ignored `test/load/.local/credentials.json` used by k6. Nothing is read from the old worktree automatically. Copy your local credential file privately if needed. The login-screen test does not need credentials.

No credentials are committed. Browser state, reports, and test output are ignored by Git. UI mode enables traces so actions and page snapshots appear in the visual runner. Command-line runs leave tracing disabled; automatic screenshots and videos are disabled. UI traces and code generation may expose credentials and page contents; keep their artifacts private. Generated login steps must use the credential loader rather than literal account details.

The original login/dashboard smoke tests use one browser worker, no retries, and no create/update/delete actions. The CRUD tests perform isolated writes as described below. Normal login/session effects and dashboard reads still occur. Playwright checks user journeys and visible controls; k6 remains the tool for the existing 200-user capacity workload. Increasing Playwright workers changes browser test parallelism and does not reproduce that workload.

## Add another module

1. Add `test/e2e/pages/vehicles.page.cjs` (or the relevant module) with reusable navigation and controls.
2. Add `test/e2e/vehicles.spec.cjs`. Import `test` and `expect` from `@playwright/test` and reuse `LoginPage` and the credential loader.
3. Navigate to the module and assert meaningful visible results. Prefer role/label selectors or app-owned test IDs. Start with read-only navigation, search, and filtering.
4. Run `npm run e2e:list`, then select the new test in `npm run e2e:ui`.
5. For create/edit/delete flows, define isolated test records and explicit cleanup separately; the current smoke tests do not implement that lifecycle.

The separate [CRUD suite](crud-automation.md) now implements real create/read/update/delete flows for vehicles, stops, routes, users, and roles. Running all tests includes those writes; use `npx playwright test login.spec.cjs dashboard.spec.cjs` for the original read-only smoke tests.

Adding a Playwright spec does not add a k6 load scenario. To load-test another module, follow the separate module-extension steps in [the load-testing guide](load-testing-guide.md).

References: [Playwright UI mode](https://playwright.dev/docs/test-ui-mode), [authentication and private browser state](https://playwright.dev/docs/auth).
