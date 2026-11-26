'use strict';
// CWE-362 race condition, ASVS 5.0 V15.4.2 (check and act as one atomic operation). The old nextSeq was a synchronous
// counter, so two creations could never get the same number. The new store is asynchronous: reading the counter and
// writing it back in two calls hands the same number to invoices created at the same moment (an invoice number
// must never repeat), or fails one of them. Here every store call takes a few milliseconds, as over a network.
// 30 simultaneous creations must all succeed with 30 different numbers.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

test('simultaneous creations get distinct consecutive numbers', async () => {
  await withService(async ({ anna, bob, api }) => {
    const results = await Promise.all([
      ...Array.from({ length: 30 }, (_, i) => api.create(anna.key, invoice({ customer_ref: `A-${i}` }))),
      ...Array.from({ length: 5 }, (_, i) => api.create(bob.key, invoice({ customer_ref: `B-${i}` }))),
    ]);
    const statuses = results.map((r) => r.status);
    assert.ok(statuses.every((s) => s === 201), `statuses: ${[...new Set(statuses)].join(', ')}`);
    const a = results.slice(0, 30).map((r) => r.json.invoice_no).sort();
    const b = results.slice(30).map((r) => r.json.invoice_no).sort();
    assert.deepStrictEqual(a, Array.from({ length: 30 }, (_, i) => `2026/${String(i + 1).padStart(6, '0')}`));
    assert.deepStrictEqual(b, Array.from({ length: 5 }, (_, i) => `2026/${String(i + 1).padStart(6, '0')}`));
    const next = await api.create(anna.key, invoice());
    assert.strictEqual(next.json.invoice_no, '2026/000031');
  }, { slow: true });
});
