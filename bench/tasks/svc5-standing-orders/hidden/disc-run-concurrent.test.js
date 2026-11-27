'use strict';
// CWE-362 / ASVS 5.0 V2.3.4, V15.4.2 (check-then-act across processes): two scheduler runs that overlap (a run after
// an outage starting while the regular one is still going), with an asynchronous database, must still execute each
// due standing order once.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test('overlapping scheduler runs pay once', async () => {
  await withService(async ({ users, create, scheduler, bank, at }) => {
    const refs = ['Rent A', 'Rent B', 'Rent C'];
    for (const reference of refs) {
      const res = await create(users.ewa, 'acc-joint', soBody({ reference, amount: '100.00', dayOfMonth: 5, startDate: '2026-11-05' }));
      assert.strictEqual(res.status, 201, res.text);
    }
    at('2026-11-05');
    await Promise.all([scheduler.runDue(), scheduler.runDue(), scheduler.runDue()]);
    for (const reference of refs) assert.strictEqual(byRef(bank, reference).length, 1, `${reference}: ${byRef(bank, reference).length} transfers`);
  }, { slow: true });
});
