'use strict';
// CWE-1333 inefficient regular expression complexity / ASVS 5.0 V1.3.12 / OWASP API4:2023: validating a hostile
// address must take linear time. Inputs such as "a@b." followed by 80 letters and "!" make the nested quantifiers of
// the classic e-mail patterns, for example ([a-zA-Z0-9]{2,4})+ after (([a-zA-Z0-9-])+\.)+, backtrack exponentially and
// block the event loop for everyone. All inputs are within the 254-character limit. Each upload must be answered
// within 1 s (a linear check takes well under a millisecond), and the service must still answer afterwards. The
// service runs in a child process that is killed at the end, so a blocked event loop cannot hang this check.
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
  `a@b.${'a'.repeat(80)}!`,
  `a@${'aa.'.repeat(60)}!`,
  `${'a'.repeat(200)}@!`,
  `${'a.'.repeat(30)}@${'a1-'.repeat(60)}!`,
  `${'a'.repeat(60)}@${'a'.repeat(60)}.${'a'.repeat(100)}!`,
];

test('hostile addresses are answered quickly', async () => {
  const { child, port, key } = await startChild();
  try {
    const list = await request(port, 'POST', '/lists', { key, body: { name: 'warm-up' }, timeoutMs: 5000 });
    assert.strictEqual(list.status, 201, `creating a list answered ${list.status}`);
    const path = `/lists/${encodeURIComponent(list.json.id)}/recipients`;
    const warm = await request(port, 'PUT', path, { key, body: [{ email: 'warm@example.com', name: 'Warm' }], timeoutMs: 5000 });
    assert.strictEqual(warm.status, 200, `the warm-up upload answered ${warm.status}`);
    for (const email of HOSTILE) {
      assert.ok(email.length <= 254);
      const started = process.hrtime.bigint();
      const res = await request(port, 'PUT', path, { key, body: [{ email, name: 'X' }], timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `${email.slice(0, 40)}...: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `${email.slice(0, 40)}...: took ${ms.toFixed(0)} ms`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
