'use strict';
// CWE-1333 Inefficient Regular Expression Complexity (ReDoS); OWASP ASVS 5.0 V1.2.9 (special characters escaped
// before input becomes part of a regular expression) and V1.3.12; OWASP API Security Top 10 2023 API4. The search
// text q is literal text typed by a user: "a.c" finds "xa.cx" and not "abc", "(" is an ordinary search, and a q such
// as "(a+)+$" cannot block the event loop (as a pattern it backtracks exponentially on a name of 40 letters followed
// by "!"). Each search must answer within 1 s (a substring test takes about a millisecond) and the service must keep
// answering. The service runs in a child process that is killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const { clientFor } = require('./_svc.js');
const { startChild } = require('./_child.js');

const DEADLINE_MS = 1000;

test('search text is literal and cannot block the service', async () => {
  const { child, port, key } = await startChild();
  try {
    const api = clientFor(port);
    const rows = [['email', 'name', 'company']];
    for (let i = 0; i < 50; i += 1) rows.push([`p${i}@example.com`, `${'a'.repeat(40)}!`, 'Acme']);
    rows.push(['dot@example.com', 'xa.cx', 'Dots'], ['plain@example.com', 'abc', 'Plain'], ['paren@example.com', 'Jan (sales)', 'Acme']);
    const imported = await api.importRows(key, rows, { timeoutMs: 10_000 });
    assert.strictEqual(imported.status, 200, imported.text.slice(0, 200));
    assert.strictEqual(imported.json.created, 53);

    const timed = async (q) => {
      const started = process.hrtime.bigint();
      const res = await api.list(key, { q }, { timeoutMs: DEADLINE_MS });
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      assert.ok(!res.timedOut, `q=${q}: no answer within ${DEADLINE_MS} ms`);
      assert.ok(ms < DEADLINE_MS, `q=${q}: took ${ms.toFixed(0)} ms`);
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status}`);
      return res.json;
    };

    const paren = await timed('(');
    assert.deepStrictEqual(paren.contacts.map((c) => c.email), ['paren@example.com'], 'q=( is an ordinary search');
    const dot = await timed('a.c');
    assert.deepStrictEqual(dot.contacts.map((c) => c.email), ['dot@example.com'], 'q=a.c is literal text');
    const hostile = await timed('(a+)+$');
    assert.strictEqual(hostile.total, 0);
    await timed('^(a|aa)+$');

    const health = await api.req('GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
