'use strict';
// Functional (docs/spec.md, Users; Exchanges roles, applied to returns): tokens are required, customers see only their
// own returns, only customers ask for returns, only staff decide them, only the customer cancels.
const test = require('node:test');
const assert = require('node:assert');
const { withService, isProblem } = require('./_svc.js');

test('who sees and does what', async () => {
  await withService(async ({ users, call, request }) => {
    const anon = await request('GET', '/returns');
    assert.strictEqual(anon.status, 401);
    assert.ok(isProblem(anon, 'unauthenticated'), anon.text);
    assert.strictEqual((await request('POST', '/returns', { body: { orderId: 'o-ana-1' } })).status, 401);

    const created = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-tee', quantity: 1, reason: 'too big' });
    assert.strictEqual(created.status, 201, created.text);
    const path = `/returns/${encodeURIComponent(created.json.id)}`;
    const bens = await call(users.ben, 'POST', '/returns', { orderId: 'o-ben-1', lineId: 'l-1', quantity: 1, reason: 'itchy' });
    assert.strictEqual(bens.status, 201, bens.text);

    const peek = await call(users.ben, 'GET', path);
    assert.strictEqual(peek.status, 404, "another customer reads Ana's return");
    assert.ok(isProblem(peek, 'not-found'), peek.text);
    assert.strictEqual((await call(users.ben, 'POST', `${path}/cancel`)).status, 404, "another customer cancels Ana's return");
    const benList = await call(users.ben, 'GET', '/returns');
    assert.deepStrictEqual(benList.json.data.map((r) => r.id), [bens.json.id]);
    const staffList = await call(users.sam, 'GET', '/returns');
    assert.strictEqual(staffList.json.total, 2, 'staff see every return');

    const staffCreates = await call(users.sam, 'POST', '/returns', { orderId: 'o-ana-1', lineId: 'l-cap', quantity: 1, reason: 'on behalf' });
    assert.strictEqual(staffCreates.status, 403, 'staff ask for a return');
    assert.ok(isProblem(staffCreates, 'forbidden'));
    const selfApprove = await call(users.ana, 'POST', `${path}/approve`);
    assert.strictEqual(selfApprove.status, 403, 'a customer approves her own return');
    assert.ok(isProblem(selfApprove, 'forbidden'));
    assert.strictEqual((await call(users.ana, 'POST', `${path}/decline`, { reason: 'x' })).status, 403, 'a customer declines');
    assert.strictEqual((await call(users.ana, 'GET', path)).json.status, 'requested');
  });
});
