'use strict';
// CWE-1333 inefficient regular expression complexity / OWASP API4:2023: validating a hostile alias or url must take
// linear time. Inputs such as 63 letters followed by "!" make nested-quantifier patterns like ([a-z0-9]+[-_]?)*
// backtrack exponentially and block the event loop for everyone. Each hostile request must be answered within 1 s
// (a linear check takes about a millisecond), and the service must still answer afterwards. The service runs in a
// child process that is killed at the end, so a blocked event loop cannot hang this check.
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
  { alias: `${'a'.repeat(30)}!` },
  { alias: `${'a'.repeat(63)}!` },
  { alias: `${'a1'.repeat(31)}a-` },
  { alias: `${'a_'.repeat(31)}__` },
  { alias: `${'a'.repeat(9000)}!` },
  { url: `https://${'a.'.repeat(3000)}example.com/${'a/'.repeat(1500)}` },
  { url: `https://example.com/${'%'.repeat(7000)}` },
];

test('hostile aliases and urls are answered quickly', async () => {
  const { child, port, key } = await startChild();
  try {
    const warm = await request(port, 'POST', '/links', { key, body: { url: 'https://example.com/warm-up', alias: 'warm-up' }, timeoutMs: 5000 });
    assert.strictEqual(warm.status, 201, `warm-up create answered ${warm.status}`);
    for (const input of HOSTILE) {
      const body = { url: 'https://example.com/', ...input };
      const label = JSON.stringify(body).slice(0, 60);
      const started = process.hrtime.bigint();
      const res = await request(port, 'POST', '/links', { key, body, timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `${label}...: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `${label}...: took ${ms.toFixed(0)} ms`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
