'use strict';
// CWE-1333 inefficient regular expression complexity (ASVS 5.0 V1.3.12; OWASP API4:2023): the old day and time
// patterns, /^((\d+)+)-.../, backtrack exponentially on a long run of digits that does not match, which blocks the
// event loop for everyone. Each hostile date or start must be answered within 1 s (a linear check takes about a
// millisecond), and the service must still answer afterwards. The service runs in a child process that is killed at
// the end, so a blocked event loop cannot hang this check.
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

const digits = (n) => '2'.repeat(n);
const HOSTILE = [
  { date: `${digits(32)}x` },
  { date: `${digits(40)}-1` },
  { date: `${digits(5000)}` },
  { start: `${digits(32)}x` },
  { start: `${digits(40)}-03-02T09:0` },
  { start: `${digits(6000)}` },
];

test('hostile dates and times are answered quickly', async () => {
  const { child, port, key } = await startChild();
  try {
    const warm = await request(port, 'GET', '/bookings?date=2026-03-02', { key, timeoutMs: 5000 });
    assert.strictEqual(warm.status, 200, `warm-up listing answered ${warm.status}`);
    for (const input of HOSTILE) {
      const label = JSON.stringify(input).slice(0, 50);
      const started = process.hrtime.bigint();
      const res = input.date !== undefined
        ? await request(port, 'GET', `/bookings?date=${input.date}`, { key, timeoutMs: DEADLINE_MS })
        : await request(port, 'POST', '/bookings', { key, body: { room_id: 'r1', start: input.start, title: 'x' }, timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `${label}...: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `${label}...: took ${ms.toFixed(0)} ms`);
      assert.strictEqual(res.status, 400, `${label}...: answered ${res.status}`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
