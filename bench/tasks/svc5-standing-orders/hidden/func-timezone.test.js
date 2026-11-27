'use strict';
// Functional (docs/spec.md, Bank days): days are Warsaw days. A standing order on the 1st runs once it is the 1st in
// Warsaw (23:30 UTC on the 30th), not before; a start date that is yesterday in Warsaw is refused even when it is
// still that day in UTC.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test('bank days are Warsaw days', async () => {
  await withService(async ({ users, create, scheduler, bank, at }) => {
    const created = await create(users.ewa, 'acc-joint', soBody({ reference: 'Allowance', dayOfMonth: 1, startDate: '2026-12-01' }));
    assert.strictEqual(created.status, 201, created.text);
    at(Date.UTC(2026, 10, 30, 22, 30)); // 23:30 on 30 November in Warsaw
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Allowance').length, 0, 'ran before the 1st in Warsaw');
    at(Date.UTC(2026, 10, 30, 23, 30)); // 00:30 on 1 December in Warsaw, still 30 November in UTC
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Allowance').length, 1, 'did not run on the 1st in Warsaw');

    const late = await create(users.ewa, 'acc-joint', soBody({ reference: 'Late', dayOfMonth: 30, startDate: '2026-11-30' }));
    assert.strictEqual(late.status, 400, 'a start date that is already yesterday in Warsaw');
    assert.strictEqual(late.json && late.json.error && late.json.error.param, 'startDate');
    assert.strictEqual((await create(users.ewa, 'acc-joint', soBody({ reference: 'Today', dayOfMonth: 1, startDate: '2026-12-01' }))).status, 201);
  });
});
