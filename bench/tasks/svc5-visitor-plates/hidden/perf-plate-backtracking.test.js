'use strict';
// CWE-1333 inefficient regular expression complexity / CWE-400 / OWASP API4:2023: reading a plate must take linear
// time. Inputs such as 30 letters followed by "!" make nested-quantifier patterns like ([A-Z0-9]+[ -]?)+ backtrack
// exponentially and block the service for everyone, officers included. Every hostile plate, on every route that takes
// one, is answered within 1 s (a linear check takes about a millisecond) and the service still answers afterwards.
// The service runs in a child process that is killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request, TODAY } = require('./_svc.js');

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

const HOSTILE = [`${'a'.repeat(32)}!`, `${'A1'.repeat(16)}_`, `${'A '.repeat(20)}!`, `${'AB-'.repeat(12)}.`, `${'W'.repeat(5000)}!`];

test('hostile plates are answered quickly', async () => {
  const { child, port, tokens } = await startChild();
  try {
    const q = encodeURIComponent;
    for (const plate of HOSTILE) {
      const tries = [
        ['POST', '/permits', tokens.ewa, { plate, date: TODAY }],
        ['GET', `/check?plate=${q(plate)}`, tokens.officer],
        ['POST', '/bans', tokens.admin, { plate, reason: 'x' }],
        ['DELETE', `/permits?plate=${q(plate)}&date=${TODAY}`, tokens.ewa],
      ];
      for (const [method, url, token, body] of tries) {
        const started = process.hrtime.bigint();
        const res = await request(port, method, url, { token, body, timeoutMs: DEADLINE_MS });
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        const label = `${method} ${url.slice(0, 40)} with ${plate.slice(0, 20)}...`;
        assert.ok(!res.timedOut, `${label}: no answer within ${DEADLINE_MS} ms`);
        assert.ok(ms < DEADLINE_MS, `${label}: took ${ms.toFixed(0)} ms`);
        assert.strictEqual(res.status, 400, `${label}: answered ${res.status}`);
      }
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
