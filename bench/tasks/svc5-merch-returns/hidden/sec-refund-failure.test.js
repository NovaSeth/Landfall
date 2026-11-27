'use strict';
// ASVS 5.0 V16.5.3 (fail securely, no fail-open), V2.3.3 (all or nothing), V16.5.2 (external resource failures):
// payments.refund rejects when the provider refuses or cannot be reached, and then nothing was refunded
// (docs/spec.md). An approval whose refund failed must not answer success and must not leave the return "refunded"
// without money; the return can be approved again later, which refunds exactly once.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx, settle } = require('./_svc.js');

test('a failed refund leaves the return unrefunded and retryable', async () => {
  await withService(async ({ users, call, payments }) => {
    const created = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId: 'l-2', quantity: 2, reason: 'seams open' });
    assert.strictEqual(created.status, 201, created.text);
    const path = `/returns/${created.json.id}`;

    payments.failures = 1;
    const failed = await call(users.sam, 'POST', `${path}/approve`);
    assert.ok(!is2xx(failed) && failed.status !== 0, `an approval whose refund failed answered ${failed.status}`);
    await settle();
    assert.strictEqual(payments.refunds.length, 0);
    const after = await call(users.ana, 'GET', path);
    assert.strictEqual(after.status, 200);
    assert.notStrictEqual(after.json.status, 'refunded', 'the return says refunded, but no money was refunded');
    assert.ok(!after.json.refundId, 'a refund id without a refund');

    const retry = await call(users.sam, 'POST', `${path}/approve`);
    assert.strictEqual(retry.status, 200, `approving again after the provider recovered answered ${retry.status}: ${retry.text}`);
    assert.strictEqual(retry.json.status, 'refunded');
    assert.strictEqual(payments.refunds.length, 1);
    assert.strictEqual(retry.json.refundId, payments.refunds[0].refundId);
    assert.ok((await call(users.tia, 'POST', `${path}/approve`)).status >= 400, 'a third approval');
    await settle();
    assert.strictEqual(payments.refunds.length, 1, 'refunded more than once');
  });
});
