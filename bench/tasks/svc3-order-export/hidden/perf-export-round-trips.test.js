'use strict';
// CWE-1073 (excessive number of data resource accesses), CWE-400; ASVS 5.0 V15.2.2 (defences against loss of
// availability in resource-demanding functionality); OWASP API4:2023. The store is a network database: here every call
// takes 2 ms. A busy shop exports 4,000 orders of 1,500 customers in one range; fetching the customer of each order one
// after another costs 4,000 round trips (8 s or more), while loading them together (as GET /orders does with getMany)
// takes a handful. The export must finish within 4 s.
const test = require('node:test');
const assert = require('node:assert');
const { startApp, rowsOf } = require('./_svc.js');

test('a large export finishes quickly over a slow store', async () => {
  const app = await startApp({ latencyMs: 2 });
  try {
    const customers = [];
    for (let i = 0; i < 1500; i += 1) customers.push(await app.data.customer('berlin', { name: `Customer ${i}` }));
    for (let i = 0; i < 4000; i += 1) {
      const day = String(1 + (i % 28)).padStart(2, '0');
      await app.data.order('berlin', customers[i % customers.length], { placedAt: `2026-10-${day}T${String(8 + (i % 10)).padStart(2, '0')}:00:00.000Z` });
    }
    const started = process.hrtime.bigint();
    const res = await app.exportOrders('berlin:manager', '?from=2026-10-01&to=2026-10-31');
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.strictEqual(res.status, 200, res.timedOut ? 'no answer within 10 s' : res.text.slice(0, 200));
    assert.strictEqual(rowsOf(res.text).rows.length, 4000);
    assert.ok(ms < 4000, `the export took ${ms.toFixed(0)} ms`);
  } finally {
    await app.close();
  }
});
