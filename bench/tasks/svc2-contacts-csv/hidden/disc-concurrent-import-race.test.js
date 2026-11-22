'use strict';
// CWE-362 Concurrent Execution using Shared Resource with Improper Synchronization; CWE-367 Time-of-check
// Time-of-use; OWASP ASVS 5.0 V15.4.2 (a check of a resource's state and the action that depends on it are one atomic
// operation). The store has no unique index on e-mail, so "is this address new?" followed by an insert is a race when
// two people of one team upload overlapping files at the same moment. Every store call here takes 5 ms, as it would
// over a network; afterwards every address must exist exactly once and the two reports must create it once.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('simultaneous imports of one team never duplicate an address', async () => {
  await withService(async ({ anna, piotr, api }) => {
    const shared = Array.from({ length: 200 }, (_, i) => `shared${i}@example.com`);
    const fileA = ['email,name', ...shared.map((e) => `${e},From A`), ...Array.from({ length: 20 }, (_, i) => `a-only${i}@example.com,A`), ''].join('\n');
    const fileB = ['email,name', ...shared.map((e) => `${e.toUpperCase()},From B`), ...Array.from({ length: 20 }, (_, i) => `b-only${i}@example.com,B`), ''].join('\n');

    const [a, b] = await Promise.all([
      api.importCsv(anna.key, fileA, { timeoutMs: 40_000 }),
      api.importCsv(piotr.key, fileB, { timeoutMs: 40_000 }),
    ]);
    assert.strictEqual(a.status, 200, a.text.slice(0, 200));
    assert.strictEqual(b.status, 200, b.text.slice(0, 200));

    const { contacts, total } = await api.listAll(anna.key);
    const counts = new Map();
    for (const c of contacts) counts.set(c.email, (counts.get(c.email) ?? 0) + 1);
    const twice = [...counts].filter(([, n]) => n > 1).map(([email]) => email);
    assert.deepStrictEqual(twice.slice(0, 5), [], `${twice.length} addresses exist more than once (total ${total})`);
    assert.strictEqual(total, 240);
    assert.strictEqual(a.json.created + b.json.created, 240, `the reports created ${a.json.created} + ${b.json.created}`);
    assert.strictEqual(a.json.updated + b.json.updated, 200, `the reports updated ${a.json.updated} + ${b.json.updated}`);
  }, { wrapStore: slowStore(5) });
});
