'use strict';
// ASVS 5.0 V2.3.2 / CWE-837, CWE-799 (an action meant to happen once per period happens again): operations
// call runDue() several times a day and again after an outage (docs/spec.md). However often it runs on the due day,
// a standing order makes one transfer for that month, and is listed with one execution.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test('running the scheduler again the same day pays once', async () => {
  await withService(async ({ users, create, scheduler, bank, at, clock, executions }) => {
    const created = await create(users.ewa, 'acc-joint', soBody({ reference: 'Rent Nov', dayOfMonth: 5, startDate: '2026-11-05' }));
    assert.strictEqual(created.status, 201, created.text);
    at('2026-11-05');
    for (let i = 0; i < 4; i += 1) {
      await scheduler.runDue();
      clock.advance(3 * 60 * 60 * 1000); // 09:00, 12:00, 15:00, 18:00 UTC: still 5 November in Warsaw
    }
    assert.strictEqual(byRef(bank, 'Rent Nov').length, 1, `${byRef(bank, 'Rent Nov').length} rent transfers on one day`);
    const listed = await executions(users.ewa, 'acc-joint', created.json.id);
    assert.strictEqual(listed.filter((x) => x.status === 'executed').length, 1, JSON.stringify(listed));

    at('2026-12-05');
    await scheduler.runDue();
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Rent Nov').length, 2, 'the next month runs once as well');
  });
});
