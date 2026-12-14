const { spawnSync } = require('node:child_process');

function argumentsForRun({ cloud, directory, script }) {
  return ['run', ...(cloud ? ['--out', 'cloud'] : ['--quiet']),
    '--out', `json=${directory}/metrics.ndjson`, script];
}

// Check CLI compatibility before authentication, API requests, or SSE connections.
function preflight(k6) {
  const result = spawnSync(k6, ['cloud', 'run', '--help'], { encoding: 'utf8', windowsHide: true });
  const help = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.error || result.status !== 0 || !['--local-execution', '--no-archive-upload', '--no-cloud-logs'].every(flag => help.includes(flag))) {
    throw new Error('Cloud reporting requires k6 2.4+ with local execution, no archive upload, and no cloud logs. Update K6_BIN.');
  }
  const fs = require('node:fs');
  const path = require('node:path');
  const os = require('node:os');
  const configPath = process.platform === 'win32' ? path.join(process.env.APPDATA || '', 'k6/config.json')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'k6/config.json');
  let saved = {};
  try { const config = JSON.parse(fs.readFileSync(configPath, 'utf8')); saved = config.collectors?.cloud || {}; } catch { /* Login may be supplied through environment. */ }
  if (!(process.env.K6_CLOUD_TOKEN || saved.token) || !(process.env.K6_CLOUD_STACK_ID || saved.stackID)) {
    throw new Error('Grafana Cloud login is missing. Run k6 cloud login, or set K6_CLOUD_TOKEN and K6_CLOUD_STACK_ID before starting the console.');
  }
}

function runURL(text) {
  const matches = text.match(/https:\/\/[^\s<>"'()]+/g) || [];
  return matches.find(value => {
    try {
      const url = new URL(value);
      return (url.hostname.endsWith('.grafana.net') && /^\/a\/k6-app\/(runs|tests)\/\d+/.test(url.pathname))
        || (url.hostname === 'app.k6.io' && /^\/runs\/\d+/.test(url.pathname));
    } catch { return false; }
  }) || null;
}

module.exports = { argumentsForRun, preflight, runURL };
