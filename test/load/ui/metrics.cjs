const fs = require('node:fs');
const path = require('node:path');
const results = path.resolve(__dirname, '../results');
function percentile(values, p = .95) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y), i = (a.length - 1) * p;
  return a[Math.floor(i)] + (a[Math.ceil(i)] - a[Math.floor(i)]) * (i % 1);
}
function summarize(directory) {
  const run = JSON.parse(fs.readFileSync(path.join(results, directory, 'run.json')));
  let summary, partial;
  try { summary = JSON.parse(fs.readFileSync(path.join(results, directory, 'summary.json'))); }
  catch (error) {
    if (!run.cancelled) throw error;
    summary = { metrics: {}, modelVersion: run.modelVersion };
    try { partial = JSON.parse(fs.readFileSync(path.join(results, directory, 'ui-metrics.json'))); } catch { /* No completed requests yet. */ }
  }
  const failed = Object.entries(summary.metrics).flatMap(([name, m]) => Object.entries(m.thresholds || {}).filter(([, t]) => !t.ok).map(([test]) => `${name}: ${test}`));
  const s = run.streams;
  const streamPass = s.opened === run.users && s.connectedMessages === run.users && s.activeAtEnd === run.users && !s.errors && !s.unexpectedDisconnects;
  return { id: directory, startedAt: run.startedAt, finishedAt: run.finishedAt, users: run.users, seconds: run.requestedSeconds,
    status: run.cancelled ? 'stopped' : run.k6ExitCode === 0 && !failed.length && streamPass ? 'passed' : 'failed',
    requests: summary.metrics.http_reqs?.values.count ?? partial?.requests ?? 0, failureRate: summary.metrics.http_req_failed?.values.rate ?? partial?.failureRate ?? 0,
    p95: summary.metrics.http_req_duration?.values['p(95)'] ?? partial?.p95 ?? null,
    cycleP95: summary.metrics.dashboard_cycle_ms?.values['p(95)'] ?? partial?.cycleP95 ?? null,
    activeStreams: s.activeAtEnd, streamErrors: s.errors, failedTargets: failed,
    cloud: run.cloud || { enabled: false }, counts: run.counts, model: summary.modelVersion || 'calibration',
    endpoints: Object.entries(summary.metrics).filter(([name]) => /^http_req_duration\{name:/.test(name)).map(([name, m]) => ({
      name: name.match(/name:([^}]+)/)[1], p95: m.values['p(95)'], target: /runtime|trip|overspeed|deviation/.test(name) ? 5000 : 1000,
      pass: Object.values(m.thresholds || {}).every(t => t.ok),
    })) };
}
function history() {
  if (!fs.existsSync(results)) return [];
  return fs.readdirSync(results).filter(n => /^\d{4}-.*-\d+vu$/.test(n)).sort().reverse().slice(0, 100).flatMap(name => {
    try { const r = summarize(name); return r.model === 'parallel-dashboard-v2' ? [r] : []; } catch { return []; }
  });
}
class MetricsTail {
  constructor(directory, startedAt) { this.file = path.join(results, directory, 'metrics.ndjson'); this.start = Date.parse(startedAt); this.offset = 0; this.pending = ''; this.durations = []; this.cycles = []; this.failed = 0; this.requests = 0; this.bins = new Map(); this.endpoints = {}; }
  async update() {
    let handle;
    try {
      handle = await fs.promises.open(this.file, 'r');
      const size = (await handle.stat()).size;
      while (this.offset < size) {
        const buffer = Buffer.alloc(Math.min(1024 * 1024, size - this.offset));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, this.offset);
        if (!bytesRead) break;
        this.offset += bytesRead;
        const lines = (this.pending + buffer.toString('utf8', 0, bytesRead)).split('\n'); this.pending = lines.pop();
        for (const line of lines) { if (line) this.point(JSON.parse(line)); }
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    finally { await handle?.close(); }
  }
  point(p) {
    if (p.type !== 'Point') return;
    const { value, tags = {}, time } = p.data;
    const seconds = Math.max(0, Math.floor((Date.parse(time) - this.start) / 5000) * 5);
    const bin = this.bins.get(seconds) || { seconds, durations: [], requests: 0, failures: 0 };
    this.bins.set(seconds, bin);
    if (p.metric === 'http_req_duration') {
      if (this.durations.length < 200000) this.durations.push(value);
      bin.durations.push(value);
      const endpoint = this.endpoints[tags.name] ||= { values: [], requests: 0, failures: 0 };
      endpoint.values.push(value); endpoint.requests++;
    }
    if (p.metric === 'http_req_failed') {
      this.requests++; this.failed += value; bin.requests++; bin.failures += value;
      const endpoint = this.endpoints[tags.name] ||= { values: [], requests: 0, failures: 0 };
      endpoint.failures += value;
    }
    if (p.metric === 'dashboard_cycle_ms') this.cycles.push(value);
  }
  snapshot() {
    return { requests: this.requests, failures: this.failed, failureRate: this.requests ? this.failed / this.requests : 0,
      p95: percentile(this.durations), cycleP95: percentile(this.cycles),
      timeline: [...this.bins.values()].sort((a, b) => a.seconds - b.seconds).map(b => ({ seconds: b.seconds, p95: percentile(b.durations), rps: b.requests / 5, failureRate: b.requests ? b.failures / b.requests : null })),
      endpoints: Object.entries(this.endpoints).map(([name, e]) => ({ name, requests: e.requests, failures: e.failures, p95: percentile(e.values), target: /runtime|trip|overspeed|deviation/.test(name) ? 5000 : 1000 })) };
  }
}
module.exports = { history, summarize, MetricsTail, results, percentile };
