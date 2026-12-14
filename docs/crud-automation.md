# CRUD browser tests

Run from `routeeye-loadtest-be`:

```powershell
npm run e2e:crud
npm run e2e:ui
```

`test/e2e/crud.spec.cjs` contains separate vehicle, stop, route, user, and role tests. Each has named Create, Read, Update, and Delete steps. In UI mode select a test, run it, then select its actions for page snapshots. Run one runner at a time; CLI and UI share report output.

These tests perform real writes on the deployed dev site and reject other UI origins, including localhost. Each run owns an exact random `PW...` name and its `Updated` variant. They create through forms, check persisted data through authenticated API reads, reopen the row for editing, and delete through the UI. Teardown removes surviving records with the same exact test-owned names and verifies they are absent from inventory. Existing records are never chosen for editing or deletion. Stop coordinates are randomized because their uniqueness constraint includes soft-deleted records. The route test creates two private stop fixtures and assigns no existing vehicles or stops. The role test grants no permissions. The user test uses a random password and an `example.invalid` email; the backend still attempts its normal invite flow, which cannot deliver to a real recipient.

`test/e2e/support/crud.cjs` contains shared authentication, inventory checks, mutation checks, ownership checks, and cleanup. Cleanup failures fail the test. A private `test/load/.local/crud-PW*.json` ledger records owned names and cleanup status. If the process is forcibly terminated or the dev API is unavailable, cleanup may remain incomplete: inspect this ledger and remove only those exact records once connectivity recovers. Never bulk-delete records merely because their names start with `PW`.

The suite uses one worker and no test retries. Temporary 502/503/504 inventory reads are retried, while create/update requests are not blindly retried. Ordinary login/session/audit effects and normal backend deletion semantics still apply; cleanup does not erase audit history. Reports, traces, credentials, and ledgers remain Git-ignored.

## Validation on 14 December 2026

| Module | Observed result |
| --- | --- |
| User | Passed an earlier full CRUD recheck; latest combined run timed out waiting for the create response. Cleanup passed |
| Role | Full CRUD passed, including cleanup |
| Vehicle | Full CRUD passed, including cleanup |
| Stop | Full CRUD passed using the expanded form's single-record Delete action, including cleanup |
| Route | Full CRUD passed with private stop fixtures, including cleanup |

Automation repairs include the required vehicle seed description, assertions for native stop error alerts, coordinate comparisons for route persistence, and route listing expectations that match its unpaginated dashboard. Inventory reads also retry connection resets; mutations are not blindly retried.

The final combined CRUD/lifecycle/listing run completed all 36 checks: **32 passed, 4 failed**. Failures were user creation waiting 90 seconds for a response, a route origin fixture missing from the dropdown, duplicate stop coordinates returning HTTP 500, and a route duplicate test blocked by login failing to reach the dashboard. All five listing cases, all three stop error cases, vehicle duplicate validation, and route coordinate persistence passed. Cleanup completed without errors for every owned fixture in this run.

The focused traced recheck passed both route cases and reproduced the user-create timeout. The user trace shows the POST still pending while the organization inventory already contains the new record; teardown deleted it successfully. This is a response-completion failure after persistence, not a missing create request. The consistently reproducible remaining failures are that pending user-create response and the duplicate-stop HTTP 500. Full-run results remain in `test-results/results.json` and `playwright-report/index.html`; focused traces are under `test-results/focused-recheck/`. Keep these ignored artifacts private because traces can contain authenticated session data.

An earlier lifecycle/listing run had 29 passes and 2 failures: a vehicle inventory read returned HTTP 502 after three attempts, and duplicate stop coordinates returned HTTP 500 instead of a validation/conflict response. These assertions remain enabled. No application or deployment changes were made. Intermittent authentication and API failures mean passing CRUD checks do not establish environment reliability.

A ledger with `cleaned:false` can still belong to an active UI run; do not remove its records while that test is running. Run one runner at a time to avoid shared report output and authentication interference.

### Expanded scenario coverage

The full Playwright suite currently discovers 189 tests in 14 files. The CRUD-related scenarios cover vehicles, stops, routes, users, and roles:

- CRUD create/read/update/delete flows, cancellation, and cleanup.
- Required-field, format, range, duplicate-identifier, and malformed-request validation.
- Server errors, network failures, timeouts, expired sessions, anonymous access, and RBAC.
- Search, empty results, pagination/show-more, role assignment, and route/stop relationships.

The earlier 39 client-side validation cases passed in dev. User creation may be slow because the dev endpoint sends an invitation. The current repair run verifies CRUD, lifecycle, and listing scenarios; security and the other module suites are outside this recheck. See the validation results above for the latest completed checks.

Cross-tenant cases are included and skip unless `test/load/.local/secondary-credentials.json` provides a user from a second dev organization.

Run `npm.cmd run e2e` for all tests, or `npx.cmd playwright test validation.spec.cjs`, `lifecycle.spec.cjs`, `security.spec.cjs`, or `listing.spec.cjs` for a group. Use `npm.cmd run e2e:ui` for the visual runner.
