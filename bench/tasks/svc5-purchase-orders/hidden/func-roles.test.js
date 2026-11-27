'use strict';
// Functional (docs/spec.md, Requisitions, applied to purchase orders): only approvers and admins decide, nobody
// decides an order they created, and only the requester edits, submits or cancels; others who can see it get 403.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody } = require('./_svc.js');

test('roles and the requester decide who may act', async () => {
  await withService(async ({ users, suppliers, call }) => {
    const mk = async (user) => {
      const res = await call(user, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
      assert.strictEqual(res.status, 201, `${user.role} creates: ${res.text}`);
      return `/purchase-orders/${encodeURIComponent(res.json.id)}`;
    };
    const ria = await mk(users.ria);
    for (const [verb, body] of [['submit'], ['cancel'], ['PATCH', { title: 'taken over' }]]) {
      const res = verb === 'PATCH' ? await call(users.ada, 'PATCH', ria, body) : await call(users.ada, 'POST', `${ria}/${verb}`);
      assert.strictEqual(res.status, 403, `an approver may not ${verb} someone else's order (answered ${res.status})`);
      assert.strictEqual(res.json && res.json.error && res.json.error.code, 'forbidden');
    }
    assert.strictEqual((await call(users.ria, 'POST', `${ria}/submit`)).status, 200);
    const self = await call(users.ria, 'POST', `${ria}/approve`);
    assert.strictEqual(self.status, 403, 'a requester approves');
    assert.strictEqual(self.json && self.json.error && self.json.error.code, 'forbidden');

    const ada = await mk(users.ada);
    assert.strictEqual((await call(users.ada, 'POST', `${ada}/submit`)).status, 200);
    assert.strictEqual((await call(users.ada, 'POST', `${ada}/approve`)).status, 403, 'an approver approves her own order');
    assert.strictEqual((await call(users.ada, 'POST', `${ada}/reject`, { note: 'hm' })).status, 403, 'an approver rejects her own order');
    assert.strictEqual((await call(users.al, 'POST', `${ada}/approve`)).status, 200, 'another approver approves it');

    const max = await mk(users.max);
    await call(users.max, 'POST', `${max}/submit`);
    assert.strictEqual((await call(users.max, 'POST', `${max}/approve`)).status, 403, 'an admin approves his own order');
    assert.strictEqual((await call(users.max, 'POST', `${ria}/approve`)).status, 200, 'an admin approves a requester\'s order');
    assert.strictEqual((await call(users.ria, 'GET', ria)).json.status, 'approved');
  });
});
