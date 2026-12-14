# routeeye-loadtest-be

RouteEye dev dashboard load testing, capacity analysis, and a local visual console for 1–200 concurrent virtual users. Uses Node.js and Grafana k6; no npm dependencies are required.

## Setup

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

- [Complete guide: implementation, monitoring, constraints, and adding modules](docs/load-testing-guide.md)
- [CLI, workload, thresholds, and results](test/load/README.md)
- [Original dashboard capacity report](docs/dashboard-load-test-2026-12-14.md)

The original report is historical evidence, not a new test run. Raw results and credentials are deliberately excluded from Git. Saved-run verification requires the original local measurements and is not a fresh-clone smoke test.

This repository is a standalone copy of the load-test tools originally developed in the backend worktree. It has its own Git history and no backend application dependencies. The frontend reference worktree is only needed when inspecting or extending workload behavior.