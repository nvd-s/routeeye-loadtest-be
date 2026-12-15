# routeeye-loadtest-be

Active load-testing scope: **citizen APIs only**, using `npm.cmd run load:citizen` or `npm.cmd run load:citizen:cloud`. Dashboard load tests are paused; their source, original commands, and historical results are preserved. Original npm commands are stored in `package.json` under `_disabledDashboardScripts`; their runner/listener invocations are commented out.

<!-- Dashboard overview preserved while disabled.

RouteEye dev dashboard load testing, capacity analysis, a local visual console for 1–200 concurrent virtual users, and Playwright browser automation. The load tools use Node.js and Grafana k6 without npm dependencies; browser tests use the Playwright dev dependency.

## Setup
-->

## Citizen setup

For the **citizen-only 50-user lifecycle test**, run `npm.cmd run load:citizen`. This uses 50 separately provisioned test accounts and exercises the selected citizen reads, writes, and uploads, with deletion disabled. See [citizen API coverage and test data](docs/citizen-api-load-testing.md).

<!-- Dashboard setup preserved while disabled. Restore the original scripts and commented runner/listener invocations to re-enable.

For the **50 concurrent user Artillery test**, run `npm.cmd run load:artillery` after installing dependencies and saving the dev test account. See [Artillery setup, logs, and HTML report](docs/artillery-load-testing.md). It runs locally without a Grafana or New Relic account. The setup below describes the existing k6 console.

1. Install Node.js 22 or later and Grafana k6. The original measurements used Node.js 24.15.0 and k6 2.4.0.
2. Set `K6_BIN` to the absolute path of your k6 executable. The sibling workspace `.tools/k6/k6-v2.4.0-windows-amd64/k6.exe` is the fallback.
3. Create `test/load/.local/credentials.json` with your dev test account:

   ```json
   {"email":"YOUR_DEV_TEST_EMAIL","password":"YOUR_DEV_TEST_PASSWORD"}
   ```

4. From this directory run:

   ```powershell
   $env:K6_BIN = 'C:\path\to\k6.exe'
   npm run load:ui
   ```

5. Open http://127.0.0.1:4178. Start with one user, inspect the results, then increase the user count and duration. Stop retains partial results.

This is an API and SSE workload using one account across virtual sessions. It does not measure browser rendering or simulate distinct identities. The target is restricted to the RouteEye dev environment. Normal login/session effects and report cache activity occur. Start/stop controls are local to your machine.

## Documentation
-->

## Documentation

For a quick browser check, run `npm.cmd run e2e:smoke` (six read-only checks), or double-click `run-smoke-tests-ui.cmd` to select those checks in the visual runner. `npm.cmd run e2e:check` runs the full selection with a five-failure stop and a 15-minute overall limit. `npm.cmd run e2e` and `e2e:ui` still include all 189 tests, including real CRUD writes; they are the full regression suite, not a startup check. Close an older Playwright runner before starting another.

Double-click `run-module-tests.cmd` to execute alerts, schedules, settings, account, navigation, and security checks and open the report. Use `run-module-tests-ui.cmd` for the interactive runner. CLI: `npm.cmd run e2e:modules`. Read [module coverage and known failures](docs/module-automation.md) before using results for a release decision.

Browser automation also lives here under `test/e2e/`. Run `npm ci`, then `npm run e2e:ui` for Playwright's visual test runner. See [Playwright setup and adding modules](docs/playwright-automation.md). Application worktrees stay in their existing sibling folders.

Run `npm run e2e:crud` for vehicle, stop, route, user, and role CRUD tests. These create real isolated dev records and clean them up; see [CRUD behavior and cleanup](docs/crud-automation.md).

- [Complete guide: implementation, monitoring, constraints, and adding modules](docs/load-testing-guide.md)
- [CLI, workload, thresholds, and results](test/load/README.md)
- [Original dashboard capacity report](docs/dashboard-load-test-2026-12-14.md)

The original report is historical evidence, not a new test run. Raw results and credentials are deliberately excluded from Git. Saved-run verification requires the original local measurements and is not a fresh-clone smoke test.

This repository is a standalone copy of the load-test tools originally developed in the backend worktree. It has its own Git history and no backend application dependencies. The frontend reference worktree is only needed when inspecting or extending workload behavior.

<!-- Dashboard Grafana instructions preserved while disabled.
## Grafana Cloud reporting

Optional Grafana Cloud reporting is now available through the console checkbox or `npm.cmd run load:cloud`. See the [account setup and lead demo guide](docs/grafana-cloud-demo.md). API execution and SSE checks stay local; API metrics stream to Grafana. Earlier sections describing local-only results document the original measurements.
-->
