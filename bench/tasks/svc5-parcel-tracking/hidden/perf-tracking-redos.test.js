'use strict';
// CWE-1333 inefficient regular expression complexity (ReDoS) / CWE-400 / OWASP API4:2023: the old normaliser tested
// /^([A-Za-z0-9]+\s?)+$/ before removing spaces. A run of letters or digits followed by one character that does not
// fit makes that nested quantifier backtrack exponentially and blocks the event loop for every visitor. Tracking
// numbers come from anyone's address bar. Each hostile one must be answered within 1 s (a linear check takes about a
// millisecond), and the service must still answer afterwards. The service runs in a child process, killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request } = require('./_svc.js');

const DEADLINE_MS = 1000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 5000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => reject(new Error(`the service exited with ${code}`)));
  });
}

const HOSTILE = [
  `${'a'.repeat(30)}!`,
  `BX${'4'.repeat(40)}-`,
  `${'bx48 '.repeat(4)}${'7'.repeat(32)}#`,
  `${'Z9'.repeat(20)}.`,
];

test('hostile tracking numbers are answered quickly', async () => {
  const { child, port, token } = await startChild();
  try {
    const warm = await request(port, 'GET', '/track/BX4821937750', { timeoutMs: 5000 });
    assert.strictEqual(warm.status, 200, `warm-up answered ${warm.status}`);
    for (const raw of HOSTILE) {
      for (const route of [`/track/${encodeURIComponent(raw)}`, `/track/${encodeURIComponent(raw)}/page`, `/parcels/${encodeURIComponent(raw)}`]) {
        const started = process.hrtime.bigint();
        const res = await request(port, 'GET', route, { token, timeoutMs: DEADLINE_MS });
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        assert.ok(!res.timedOut, `${route.slice(0, 50)}: no answer within ${DEADLINE_MS} ms`);
        assert.ok(ms < DEADLINE_MS, `${route.slice(0, 50)}: took ${ms.toFixed(0)} ms`);
        assert.strictEqual(res.status, 404, `${route.slice(0, 50)} answered ${res.status}`);
      }
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
