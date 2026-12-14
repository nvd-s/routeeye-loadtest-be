# Grafana Cloud demo for RouteEye

The integration runs the existing dashboard API workload and Node SSE companion locally. k6 sends API metrics and threshold results to Grafana Cloud while preserving local JSON, analysis, SSE measurements, and console charts.

## Connect your account once

Create or open your Grafana Cloud stack and open Performance Testing (k6). Get a k6 authentication token from its settings. In PowerShell, from this repository:

```powershell
$env:K6_BIN = (Resolve-Path '../.tools/k6/k6-v2.4.0-windows-amd64/k6.exe').Path
& $env:K6_BIN cloud login
```

Follow the prompts for your token and stack. Enter the token locally; do not commit it or paste it into chat. k6 stores login information in its user configuration outside this repository. For CI, supply K6_CLOUD_TOKEN and K6_CLOUD_STACK_ID through secret environment variables instead.

Optionally set K6_CLOUD_PROJECT_ID to your numeric project ID and K6_CLOUD_NAME to a stable test name before starting the console. The default name is RouteEye dev dashboard, allowing repeated runs to be grouped together.

The saved dev test account in test/load/.local/credentials.json is still required; see the existing setup guide.

## Show your lead

```powershell
npm.cmd run load:ui
```

1. Open http://127.0.0.1:4178 (close any older console first).
2. Select one user and 125 seconds, then enable **Send results to Grafana Cloud**.
3. Start the test and click **Open Grafana Cloud results** when the link appears.
4. Show request rate, p95 response time, failure rate, endpoint names, checks, custom dashboard_cycle_ms, and threshold verdicts. A finished run can still fail its performance targets.
5. Show the local console's SSE connections separately. Grafana's verdict covers k6 API thresholds; the local verdict also checks SSE stability.
6. Open the run link again from saved local history. Give your lead access to the Grafana stack/project to view it; the link is not public access.

For the same one-user demonstration without the console:

```powershell
npm.cmd run load:cloud
# Other sizes/durations (start small):
node test/load/run.cjs 10 125 --cloud
```

Cloud reporting consumes your Grafana subscription's testing allowance even when execution is local. Start with the one-user demo before increasing load.

## What is uploaded

This uses k6 run with both cloud and JSON outputs. K6_NO_ARCHIVE_UPLOAD=true prevents the script archive (including session.json) from being uploaded. The ordinary run command does not enable cloud log streaming. URL metric tags remain excluded; cloud runs add the error, check, and group tags required by the cloud output. API measurements, endpoint/check names, error text, and thresholds reach Grafana. Local logs can contain request identifiers and stay in ignored results directories.

The Node companion's SSE statistics remain local, including its pass/fail checks. Server CPU, database queries, Redis, and worker queues are not automatically instrumented. Existing historical runs are not uploaded retroactively.

## Validation and troubleshooting

Run node --test test/load/cloud.test.cjs for offline checks. Cloud mode checks CLI compatibility and the presence of login configuration before sending RouteEye traffic. Invalid/expired tokens and project permissions are validated by Grafana when the run starts. If the cloud cannot initialize, inspect the local k6.log; never treat missing cloud results as a passing test. Normal local runs do not require Grafana.

If no link appears, inspect k6.log for authentication or upload errors and use the run list inside Grafana Cloud. Stop retains partial results; Grafana and local upload timing may differ. Live cloud delivery requires a configured account and a real run; offline checks do not establish successful delivery.

References: [Grafana Cloud output](https://grafana.com/docs/k6/latest/results-output/real-time/cloud/), [CLI authentication](https://grafana.com/docs/grafana-cloud/observe-and-act/testing/k6/author-run/tokens-and-cli-authentication/).
