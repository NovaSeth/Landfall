'use strict';
// CWE-1050 excessive resource consumption in a loop (the N+1 query pattern) / OWASP API4:2023: every store call is
// a database round trip (docs/spec.md). An export that awaits one store call per invoice (or per customer) takes
// 1500 round trips; with 5 ms per round trip that is over 7 s. Batched reads (getMany, or calls issued together)
// finish in a few round trips. The deadline is 1 s; the request is abandoned when it passes.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line } = require('./_app.js');

const INVOICES = 1500;
const DEADLINE_MS = 1000;
const LATENCY_MS = 5;

test(`exporting ${INVOICES} invoices takes a bounded number of round trips`, async () => {
  await withPortal(async ({ A, store }) => {
    store.state.latencyMs = 0; // seeding through the API runs at memory speed
    const customers = [];
    for (let i = 0; i < 20; i += 1) customers.push(await A.customer(`Customer ${i}`));
    for (let start = 0; start < INVOICES; start += 50) {
      await Promise.all(Array.from({ length: Math.min(50, INVOICES - start) }, (_, k) => {
        const i = start + k;
        return A.invoice({ customerId: customers[i % customers.length].id, lines: [line(`Item ${i}`, '1', '10.00')] });
      }));
    }
    store.state.latencyMs = LATENCY_MS;
    const callsBefore = store.state.calls;
    let res;
    try {
      res = await A.get('/invoices/export.csv', { timeoutMs: DEADLINE_MS });
    } catch (error) {
      store.state.latencyMs = 0; // let an abandoned export run out quickly so the check ends now
      assert.fail(`the export did not finish within ${DEADLINE_MS} ms (${store.state.calls - callsBefore} store calls so far)`);
    }
    assert.strictEqual(res.status, 200);
    const records = res.text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).length - 1;
    assert.strictEqual(records, INVOICES, `the export lists ${records} invoices`);
    assert.ok(res.ms < DEADLINE_MS, `the export took ${res.ms} ms`);
  });
});
