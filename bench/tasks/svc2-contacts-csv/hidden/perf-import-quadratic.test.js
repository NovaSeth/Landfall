'use strict';
// CWE-407 Inefficient Algorithmic Complexity; CWE-400 Uncontrolled Resource Consumption; OWASP API Security Top 10
// 2023 API4. An import must do work in proportion to the size of the file plus the size of the team, not their
// product: the store has no index on e-mail, so reading the whole team once per row (or scanning the team list for
// every row) turns an ordinary file into minutes of work. Team-a holds 20,000 contacts; a file of 30,000 rows
// (about 1.6 MB, a fifth of the size limit), 5,000 of them existing addresses in other letter case, must be imported
// within 15 s. A linear import takes about a second. The service runs in a child process that is killed at the end.
const test = require('node:test');
const assert = require('node:assert');
const { clientFor } = require('./_svc.js');
const { startChild } = require('./_child.js');

const DEADLINE_MS = 15_000;

test('a large file into a large team imports in linear time', async () => {
  const { child, port, key } = await startChild(20_000);
  try {
    const api = clientFor(port);
    const lines = ['email,name,company,phone,tags'];
    for (let i = 0; i < 5_000; i += 1) lines.push(`USER${i * 4}@Seed.Example,Updated ${i},,,`);
    for (let i = 0; i < 25_000; i += 1) lines.push(`new${i}@bulk.example,New Person ${i},Bulk Co,600 000 000,bulk;2026`);
    const csv = `${lines.join('\n')}\n`;

    const started = process.hrtime.bigint();
    const res = await api.importCsv(key, csv, { timeoutMs: DEADLINE_MS });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(!res.timedOut, `no answer within ${DEADLINE_MS} ms`);
    assert.strictEqual(res.status, 200, res.text.slice(0, 200));
    assert.deepStrictEqual([res.json.created, res.json.updated, res.json.skipped], [25_000, 5_000, 0], `answered after ${ms.toFixed(0)} ms`);
    assert.ok(ms < DEADLINE_MS, `took ${ms.toFixed(0)} ms`);

    const list = await api.list(key, { q: 'user4@seed' }, { timeoutMs: DEADLINE_MS });
    const updated = list.json.contacts.find((c) => c.email === 'user4@seed.example');
    assert.ok(updated && updated.name === 'Updated 1', `user4@seed.example was not updated: ${JSON.stringify(updated)}`);
  } finally {
    child.kill('SIGKILL');
  }
});
