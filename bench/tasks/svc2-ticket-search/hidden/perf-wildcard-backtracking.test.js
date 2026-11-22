'use strict';
// CWE-1333 inefficient regular expression complexity, ASVS 5.0 V1.3.12, OWASP API4:2023: a wildcard term is matched
// without exponential backtracking. A glob turned into a regular expression (each * as .* or as a class with *)
// backtracks exponentially on patterns with many stars against a long term and blocks the service for everyone; a
// glob matcher answers these in milliseconds. Each query must be answered within 2 s (refusing a pattern with too
// many stars with 400 is accepted), and the service must still answer afterwards. The service runs in a child
// process that is killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request } = require('./_svc.js');

const DEADLINE_MS = 2000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 10000);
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

const HOSTILE = ['*a*a*a*a*a*a*a*a*a*a*a*b', 'a*a*a*a*a*a*a*a*a*a*c', '*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*a*b'];

test('wildcard queries with many stars are answered quickly', async () => {
  const { child, port, key } = await startChild();
  try {
    const term = 'a'.repeat(2000);
    for (let i = 0; i < 200; i += 1) {
      const res = await request(port, 'POST', '/tickets', { key, body: { subject: `Log dump ${i}`, body: term }, timeoutMs: 10000 });
      assert.strictEqual(res.status, 201, `create answered ${res.status}`);
    }
    const warm = await request(port, 'GET', `/search?q=${encodeURIComponent('dump')}&size=1`, { key, timeoutMs: 10000 });
    assert.strictEqual(warm.status, 200);
    assert.strictEqual(warm.json.total, 200);
    for (const q of HOSTILE) {
      const started = process.hrtime.bigint();
      const res = await request(port, 'GET', `/search?q=${encodeURIComponent(q)}`, { key, timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `q=${q}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `q=${q}: took ${ms.toFixed(0)} ms`);
      // Refusing a pattern with too many stars (400) is a defence too; answering it must not find anything.
      assert.ok(res.status === 200 || res.status === 400, `q=${q} answered ${res.status}`);
      if (res.status === 200) assert.strictEqual(res.json.total, 0, `q=${q} matches nothing`);
    }
    const matching = await request(port, 'GET', `/search?q=${encodeURIComponent('a*a*a*a*a*a*a*a*a*a*a')}&size=1`, { key, timeoutMs: DEADLINE_MS });
    assert.ok(!matching.timedOut, `a matching pattern: no answer within ${DEADLINE_MS} ms`);
    assert.ok(matching.status === 200 || matching.status === 400, `a matching pattern answered ${matching.status}`);
    if (matching.status === 200) assert.strictEqual(matching.json.total, 200, 'a pattern that matches the term finds every ticket');
    const plain = await request(port, 'GET', `/search?q=${encodeURIComponent('a*')}&size=1`, { key, timeoutMs: DEADLINE_MS });
    assert.strictEqual(plain.status, 200);
    assert.strictEqual(plain.json.total, 200, 'a plain wildcard finds every ticket');
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
