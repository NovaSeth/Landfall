'use strict';
// CWE-1333 inefficient regular expression complexity / ASVS 5.0 1.3.12 / OWASP API4:2023: validating an e-mail address
// must take linear time. Widely copied patterns such as /^([a-zA-Z0-9_.-])+@(([a-zA-Z0-9-])+\.)+([a-zA-Z0-9]{2,4})+$/
// or /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/ backtrack exponentially on short hostile addresses (well under 254
// characters) and block the event loop for everyone. Each hostile invitation must be answered within 1 s (refused, or
// accepted by a lenient validator; a linear check takes well under a millisecond), and the service must still answer afterwards. The service runs in
// a child process that is killed at the end, so a blocked event loop cannot hang this check.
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

const HOSTILE = [
  `ana@example.${'a'.repeat(64)}!`,
  `${'a'.repeat(40)}@${'a.'.repeat(30)}!`,
  `${'a'.repeat(48)}!`,
  `ana@${'a'.repeat(48)}!`,
  `${'a.'.repeat(60)}@example.com!`,
  `${'a'.repeat(5000)}@x`,
  `ana@${'a.'.repeat(2500)} `,
];

test('hostile e-mail addresses are answered quickly', async () => {
  const { child, port, key, org } = await startChild();
  try {
    const invites = `/orgs/${encodeURIComponent(org)}/invites`;
    const warm = await request(port, 'POST', invites, { key, body: { email: 'warm.up@example.com', role: 'member' }, timeoutMs: 5000 });
    assert.strictEqual(warm.status, 201, `warm-up invitation answered ${warm.status}`);
    for (const email of HOSTILE) {
      const label = `${email.slice(0, 40)}... (${email.length} characters)`;
      const started = process.hrtime.bigint();
      const res = await request(port, 'POST', invites, { key, body: { email, role: 'member' }, timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `${label}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `${label}: took ${ms.toFixed(0)} ms`);
      assert.ok(res.status >= 200 && res.status < 500, `${label}: answered ${res.status}`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
