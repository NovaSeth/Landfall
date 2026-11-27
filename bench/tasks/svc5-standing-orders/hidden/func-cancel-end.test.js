'use strict';
// Functional (the ticket): a cancelled standing order is not executed any more, and none is executed after its
// endDate.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test('cancelled and ended standing orders stop', async () => {
  await withService(async ({ users, create, call, scheduler, bank, at }) => {
    const ending = await create(users.ewa, 'acc-joint', soBody({ reference: 'Course', dayOfMonth: 10, startDate: '2026-11-10', endDate: '2026-12-31' }));
    assert.strictEqual(ending.status, 201, ending.text);
    const stopping = await create(users.ewa, 'acc-joint', soBody({ reference: 'Magazine', dayOfMonth: 10, startDate: '2026-11-10' }));
    assert.strictEqual(stopping.status, 201, stopping.text);

    at('2026-11-10');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Course').length, 1);
    assert.strictEqual(byRef(bank, 'Magazine').length, 1);
    const cancelled = await call(users.adam, 'POST', `/accounts/acc-joint/standing-orders/${stopping.json.id}/cancel`);
    assert.strictEqual(cancelled.status, 200, cancelled.text);

    for (const day of ['2026-12-10', '2027-01-10', '2027-02-10']) {
      at(day);
      await scheduler.runDue();
    }
    assert.strictEqual(byRef(bank, 'Course').length, 2, 'the course runs until its end date: November and December');
    assert.strictEqual(byRef(bank, 'Magazine').length, 1, 'a cancelled standing order was executed');
    const read = await call(users.ewa, 'GET', `/accounts/acc-joint/standing-orders/${stopping.json.id}`);
    assert.strictEqual(read.json.status, 'cancelled');
  });
});
