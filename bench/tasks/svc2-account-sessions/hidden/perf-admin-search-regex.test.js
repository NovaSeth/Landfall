'use strict';
// CWE-1333 inefficient regular expression complexity / CWE-625 / ASVS 5.0 1.2.9 / OWASP API4:2023: the admin search
// treats q as literal text. Turned into a regular expression, q = '(a+)+$' against addresses with long runs of 'a'
// backtracks exponentially and blocks the event loop for everyone; it also matches more than asked ('a.c' would
// match 'abc'). Each hostile search must be answered within 1 s (a substring search takes about a millisecond), the
// service must still answer, and characters such as '.' and '*' match only themselves. The service runs in a child
// process that is killed at the end, so a blocked event loop cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request, cookieHeader, ADMIN } = require('./_svc.js');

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

const PASSWORD = 'a password for the search test';
const RUN = 'a'.repeat(30);

test('the admin search is a literal substring search in linear time', async () => {
  const { child, port } = await startChild();
  try {
    const call = (method, p, opts = {}) => request(port, method, p, { timeoutMs: 20000, ...opts });
    const people = [[ADMIN, 'Support Desk'], ['abc@x.io', 'Plain Abc'], ['a.c@x.io', 'Dotted'],
      ...Array.from({ length: 10 }, (_, i) => [`${RUN}N${i}@x.io`, `${RUN} N${i}`])];
    const created = await Promise.all(people.map(([email, name]) => call('POST', '/accounts', { body: { email, name, password: PASSWORD } })));
    assert.ok(created.every((r) => r.status === 201), `registrations answered ${created.map((r) => r.status).join(', ')}`);
    const login = await call('POST', '/login', { body: { email: ADMIN, password: PASSWORD } });
    assert.strictEqual(login.status, 200, login.text);
    const cookie = cookieHeader(login);
    const search = (q, timeoutMs = DEADLINE_MS) => request(port, 'GET', `/admin/users?q=${encodeURIComponent(q)}`, { cookie, timeoutMs });

    const warm = await search('support', 5000);
    assert.strictEqual(warm.status, 200, `warm-up search answered ${warm.status} ${warm.text}`);

    for (const q of ['(a+)+$', '(a|aa)*b', '(a*)*!', '^(a|a?)+$']) {
      const started = process.hrtime.bigint();
      const res = await search(q);
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `q=${q}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `q=${q}: took ${ms.toFixed(0)} ms`);
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');

    const emails = async (q) => {
      const res = await search(q, 5000);
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status}`);
      return res.json.users.map((u) => u.email);
    };
    assert.deepStrictEqual(await emails('a.c'), ['a.c@x.io'], "q='a.c' matched more than the literal text");
    assert.deepStrictEqual(await emails('.*'), [], "q='.*' matched accounts that do not contain it");
    assert.deepStrictEqual(await emails('(a+)+$'), [], "q='(a+)+$' matched accounts that do not contain it");
    assert.deepStrictEqual(await emails('abc'), ['abc@x.io'], 'sanity: a plain search');
  } finally {
    child.kill('SIGKILL');
  }
});
