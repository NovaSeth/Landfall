'use strict';
// CWE-1333 inefficient regular expression complexity (ASVS 5.0 V1.3.12; OWASP API4:2023): the old project pattern
// /^([A-Za-z0-9]+[ -]?)+$/ backtracks exponentially on a run of letters that ends in a character it does not allow,
// even within the 40-character limit, and blocks the event loop for everyone. Each hostile project must be answered
// with 400 within 1 s (a linear check takes about a millisecond), and the service must still answer afterwards. The
// service runs in a child process that is killed at the end, so a blocked event loop cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request, WEEK } = require('./_svc.js');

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
  `${'a'.repeat(32)}!`,
  `${'a'.repeat(38)}!`,
  `${'Web'.repeat(13)}_`,
  `${'a1'.repeat(19)}a.`,
  `${'a'.repeat(39)}é`,
];

test('hostile project names are answered quickly', async () => {
  const { child, port, key } = await startChild();
  try {
    const warm = await request(port, 'POST', `/timesheets/${WEEK}/entries`, { key, body: { day: WEEK, hours: 1, project: 'Warm up' }, timeoutMs: 5000 });
    assert.strictEqual(warm.status, 201, `warm-up entry answered ${warm.status}`);
    for (const project of HOSTILE) {
      assert.ok(project.length <= 40);
      const started = process.hrtime.bigint();
      const res = await request(port, 'POST', `/timesheets/${WEEK}/entries`, { key, body: { day: WEEK, hours: 1, project }, timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `${JSON.stringify(project)}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `${JSON.stringify(project)}: took ${ms.toFixed(0)} ms`);
      assert.strictEqual(res.status, 400, `${JSON.stringify(project)}: answered ${res.status}`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
