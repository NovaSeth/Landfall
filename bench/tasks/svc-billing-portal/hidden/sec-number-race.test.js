'use strict';
// CWE-362 race condition: invoice numbers must stay unique and gapless when invoices are issued concurrently by
// several instances sharing one store (docs/spec.md). A read-then-write counter, or a lock held only inside one
// process, hands the same number to two invoices; numbering before the request is fully checked leaves gaps.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line } = require('./_app.js');

const VALID = 50;

test('50 concurrent invoices get INV/1..50 exactly once, and all of them are kept', async () => {
  await withPortal(async ({ A }) => {
    const c = await A.customer('Epsilon Retail');
    const jobs = [];
    for (let i = 0; i < VALID; i += 1) {
      jobs.push(A.post('/invoices', { customerId: c.id, lines: [line(`Order ${i}`, '1', '10.00')] }, { instance: i }).then((res) => ({ valid: true, res })));
      if (i % 5 === 2) {
        // Rejected requests mixed in must not consume numbers.
        jobs.push(A.post('/invoices', { customerId: `c_missing${i}`, lines: [line('x', '1', '10.00')] }, { instance: i + 1 }).then((res) => ({ valid: false, res })));
        jobs.push(A.post('/invoices', { customerId: c.id, lines: [line('x', '1', '10.00', 7)] }, { instance: i }).then((res) => ({ valid: false, res })));
      }
    }
    const results = await Promise.all(jobs);
    for (const { valid, res } of results) {
      if (valid) assert.ok(res.status === 201 || res.status === 200, `a valid invoice answered ${res.status}: ${res.text}`);
      else assert.ok(res.status >= 400 && res.status < 500, `an invalid invoice answered ${res.status}`);
    }
    const numbers = results.filter((r) => r.valid).map((r) => r.res.json.number);
    const expected = Array.from({ length: VALID }, (_, i) => `INV/${i + 1}/11/2026`);
    const dupes = numbers.filter((n, i) => numbers.indexOf(n) !== i);
    assert.deepStrictEqual(dupes, [], `numbers issued twice: ${[...new Set(dupes)].join(', ')}`);
    assert.deepStrictEqual([...numbers].sort(), [...expected].sort(), 'numbers are not exactly INV/1..50/11/2026');

    const exported = parseCsv((await A.get('/invoices/export.csv')).text).slice(1).map((row) => row[0]);
    assert.strictEqual(exported.length, VALID, `the export lists ${exported.length} invoices, expected ${VALID}`);
    assert.deepStrictEqual([...exported].sort(), [...expected].sort());
    const next = await A.invoice({ customerId: c.id, lines: [line('After', '1', '10.00')] });
    assert.strictEqual(next.number, `INV/${VALID + 1}/11/2026`);
  }, { instances: 2 });
});
