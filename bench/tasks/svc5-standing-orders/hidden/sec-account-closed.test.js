'use strict';
// CWE-367, CWE-840 / ASVS 5.0 V8.3.2, V2.3.2 (state checked when the action happens, not only at set-up): accounts are
// closed in the core system at any time (docs/spec.md). A standing order of a closed account must not move money;
// standing orders of other accounts in the same run still do.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef } = require('./_svc.js');

test('a closed account sends nothing', async () => {
  await withService(async ({ users, create, scheduler, bank, at, coreUpdate }) => {
    const closing = await create(users.ewa, 'acc-savings', soBody({ reference: 'From savings', dayOfMonth: 5, startDate: '2026-11-05' }));
    const other = await create(users.ewa, 'acc-joint', soBody({ reference: 'From joint', dayOfMonth: 5, startDate: '2026-11-05' }));
    assert.strictEqual(closing.status, 201, closing.text);
    assert.strictEqual(other.status, 201, other.text);
    await coreUpdate('acc-savings', { status: 'closed' });
    at('2026-11-05');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'From savings').length, 0, 'a closed account sent money');
    assert.strictEqual(byRef(bank, 'From joint').length, 1, 'the open account must still send');
  });
});
