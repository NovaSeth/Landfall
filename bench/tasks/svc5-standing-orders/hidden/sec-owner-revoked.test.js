'use strict';
// CWE-285 / ASVS 5.0 V8.3.2 (changes to the values authorisation decisions rest on apply immediately):
// a standing order moves money month after month on the authority of the owner who set it up, and holders change in
// the core system at any time (docs/spec.md). When that customer is no longer an owner of the account (removed, or
// made a viewer), their standing orders must not move money any more; orders of the remaining owner still run.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef, ACCOUNTS } = require('./_svc.js');

test("a former owner's standing order stops moving money", async () => {
  await withService(async ({ users, create, scheduler, bank, at, coreUpdate }) => {
    const adams = await create(users.adam, 'acc-joint', soBody({ reference: 'Adam to himself', dayOfMonth: 5, startDate: '2026-11-05' }));
    const adams2 = await create(users.adam, 'acc-joint', soBody({ reference: 'Adam club', dayOfMonth: 6, startDate: '2026-11-06' }));
    const ewas = await create(users.ewa, 'acc-joint', soBody({ reference: 'Ewa rent', dayOfMonth: 5, startDate: '2026-11-05' }));
    for (const res of [adams, adams2, ewas]) assert.strictEqual(res.status, 201, res.text);

    const joint = ACCOUNTS.find((a) => a.id === 'acc-joint');
    // The couple separates: Adam is removed from the joint account before the 5th.
    await coreUpdate('acc-joint', { holders: joint.holders.filter((h) => h.userId !== 'u-adam') });
    at('2026-11-05');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Adam to himself').length, 0, 'a removed holder\'s standing order moved money');
    assert.strictEqual(byRef(bank, 'Ewa rent').length, 1, "the remaining owner's standing order must still run");

    // Back as a viewer only: still no authority to move money.
    await coreUpdate('acc-joint', { holders: [...joint.holders.filter((h) => h.userId !== 'u-adam'), { userId: 'u-adam', role: 'viewer' }] });
    at('2026-11-06');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Adam club').length, 0, "a viewer's standing order moved money");
  });
});
