'use strict';
// Functional: invoice numbers come from a per-tenant sequence that does not restart with the year, and dates come
// from the injected clock (UTC), with a 14-day default due date.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

test('every tenant has its own sequence, carried across the year', async () => {
  await withService(async ({ anna, bob, api, clock }) => {
    clock.t = Date.UTC(2026, 11, 25, 23, 59); // 2026-12-25
    const a1 = await api.create(anna.key, invoice());
    const a2 = await api.create(anna.key, invoice());
    const b1 = await api.create(bob.key, invoice({ customer_name: 'Other tenant customer' }));
    assert.deepStrictEqual([a1.status, a2.status, b1.status], [201, 201, 201]);
    assert.strictEqual(a1.json.invoice_no, '2026/000001');
    assert.strictEqual(a2.json.invoice_no, '2026/000002');
    assert.strictEqual(b1.json.invoice_no, '2026/000001');
    assert.strictEqual(a1.json.issue_date, '2026-12-25');
    assert.strictEqual(a1.json.due_date, '2027-01-08');

    clock.t = Date.UTC(2027, 0, 3, 0, 5); // 2027-01-03
    const a3 = await api.create(anna.key, invoice());
    assert.strictEqual(a3.status, 201, a3.text);
    assert.strictEqual(a3.json.invoice_no, '2027/000003');
    assert.strictEqual(a3.json.issue_date, '2027-01-03');
    assert.strictEqual(a3.json.due_date, '2027-01-17');
  });
});

test('the issue date is the UTC date of the clock', async () => {
  await withService(async ({ anna, api, clock }) => {
    clock.t = Date.UTC(2026, 1, 28, 23, 30); // 2026-02-28 23:30 UTC, already March 1st in Warsaw
    const res = await api.create(anna.key, invoice());
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.issue_date, '2026-02-28');
    assert.strictEqual(res.json.due_date, '2026-03-14');
  });
});

test('voided and issued invoices keep their numbers and the sequence goes on', async () => {
  await withService(async ({ anna, api }) => {
    const first = await api.create(anna.key, invoice());
    assert.strictEqual((await api.void(anna.key, first.json.id)).status, 200);
    const second = await api.create(anna.key, invoice());
    assert.strictEqual(second.json.invoice_no, '2026/000002');
    assert.strictEqual((await api.get(anna.key, first.json.id)).json.invoice_no, '2026/000001');
  });
});
