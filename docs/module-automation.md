# Alerts, schedules, settings, and account automation

## One-click execution

Install dependencies with `npm.cmd ci` and keep the dev credentials in the ignored local credential file described in [the Playwright guide](playwright-automation.md). Google Chrome must be installed.

Double-click `run-module-tests.cmd` from this repository. It runs the module suite and opens the Playwright HTML report even when tests fail. A nonzero exit code means the run failed. For step-by-step inspection, double-click `run-module-tests-ui.cmd`, then press Run all in the Playwright window. Double-click `run-all-tests.cmd` to include the earlier vehicle/stop/route/user/role CRUD and validation suites. JSON results are written to the ignored `test-results/results.json` and the HTML report to `playwright-report/`.

```powershell
npm.cmd run e2e:modules
npm.cmd run e2e:modules:ui
npm.cmd run e2e:report
```

`npm.cmd run e2e` includes the earlier CRUD and validation suites as well. Earlier CRUD tests create isolated records and clean them up. The new `@modules` tests intercept application mutations and do not persist account, password, alert, schedule, or organization settings changes. Login/session effects and dev reads still occur. Production targets remain blocked by configuration.

## Coverage matrix

| Module | Positive cases | Negative cases | Evidence type |
| --- | --- | --- | --- |
| Navigation | Desktop menu links; direct URLs; reload; back/forward; own profile; organization menu; logout | Signed-out module access; dashboard access after logout | Live dev browser; mocked own-user read |
| Alerts | Empty state; search match/clear; expand unread and mark read; star; delete selected fixture | Search no results; failed mark-read/delete request | Mocked alert responses in real browser |
| Schedules | Listing/search; cancel add; daily/weekly/monthly/one-time forms; update/reload; cancel/confirm delete | Incomplete/whitespace name; missing route; weekly days missing; end date missing; zero occurrences; 403/409/500/504/offline update | Dev navigation and mocked schedule updates |
| Settings | Tab navigation; cancel chat name change; save success | Chat name over 60 characters; permission/session failure; conflict; server/gateway/offline failures | Dev UI with intercepted mutations |
| Account | Own profile; cancel edit; update success and local user state; mocked password reset; cancel reset | Empty/single/whitespace name; missing/invalid email; update conflict/errors; password length, character classes, mismatch; reset failure | Dev UI with intercepted mutations |
| API access | Authentication rejected for protected reads | Anonymous and invalid bearer-token reads for alerts/counts/starred, schedule list/detail, settings, account | Live read-only API calls |

Tags include `@modules`, `@account`, `@alerts`, `@schedule`, `@settings`, `@navigation`, `@negative`, `@mocked`, and `@security`. For example: `npx.cmd playwright test --grep "@modules.*@settings"`.

The fixtures block unexpected API mutations. Mock handlers installed for each scenario fulfill the intended request locally. Account contract tests also mock the own-user read to isolate form behavior from inconsistent dev profile loading. They assert payloads, visible errors, retry controls, and local state. This does not prove that the deployed backend persists valid updates correctly.

## Release limitations and observed defects

The live API access run on 14 December 2026 passed 8 of 14 checks and failed 6. With syntactically complete organization parameters, `/api/alert/starred` and `/api/appSettings/organization` returned HTTP 200 to both anonymous requests and invalid bearer tokens. These tests require HTTP 401 or 403. This establishes missing authentication rejection; it does not establish which sensitive data, if any, was returned.

Schedule detail also failed authentication rejection. The reference backend registers `/schedule/id`, `/alert/starred`, and `/appSettings/organization` without `authenticateUser`. The tests deliberately retain failing expectations. Review intended public access, enforce authentication and tenant scope where appropriate, and rerun against a deployed fix before release. No backend access rules were changed by this automation task.

Browser verification also found that a signed-out visit to `/schedule` can render the schedule shell without returning to login, and that zero occurrences prevents schedule submission without displaying the expected validation message. These remain failing regression cases, rather than expected-failure annotations.

The suite is bounded regression coverage, not an exhaustive proof of all positive and negative scenarios. Remaining release evidence includes real persistence and rollback for account/settings changes in an isolated organization; schedule creation with complete stop timings and vehicle assignment; overnight/time-zone and recurrence boundaries; bulk alert read/unread and pagination; upload validation; responsive/accessibility coverage; and cross-tenant/RBAC checks with authorized accounts from distinct organizations and roles. Mocked success checks cannot replace these integration checks.

These are functional browser checks. Concurrent-user capacity testing remains the separate k6 dashboard workload; the new module tests do not add alert/schedule/settings load scenarios.

All tests remain dev-only. A green mocked browser suite alone is insufficient to certify production readiness. Use the full run report, resolve live security failures, and verify the remaining integration cases in an isolated dev organization before deployment.
