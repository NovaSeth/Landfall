'use strict';
// Functional (docs/spec.md, Organisations; Requisitions, Who sees what): requesters see only their own purchase
// orders, approvers and admins all of their organisation's; for anyone else an order does not exist (404).
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, listAll } = require('./_svc.js');

test('who sees which purchase order', async () => {
  await withService(async ({ users, suppliers, call }) => {
    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    const { id } = created.json;
    const path = `/purchase-orders/${encodeURIComponent(id)}`;

    for (const name of ['ria', 'ada', 'max']) {
      assert.strictEqual((await call(users[name], 'GET', path)).status, 200, `${name} reads it`);
      assert.ok((await listAll(call, users[name])).some((po) => po.id === id), `${name} lists it`);
    }
    for (const name of ['rob', 'sam', 'sia']) {
      const res = await call(users[name], 'GET', path);
      assert.strictEqual(res.status, 404, `${name} must not see it (answered ${res.status})`);
      assert.strictEqual(res.json && res.json.error && res.json.error.code, 'not_found');
      assert.ok(!(await listAll(call, users[name])).some((po) => po.id === id), `${name} lists it`);
    }
    assert.strictEqual((await call(users.rob, 'POST', `${path}/cancel`)).status, 404, 'another requester cancels');
    assert.strictEqual((await call(users.rob, 'PATCH', path, { title: 'mine now' })).status, 404, 'another requester edits');
    assert.strictEqual((await call(users.ria, 'POST', `${path}/submit`)).status, 200);
    assert.strictEqual((await call(users.sam, 'POST', `${path}/approve`)).status, 404, 'an approver of another organisation');
    assert.strictEqual((await call(users.sia, 'POST', `${path}/reject`, { note: 'no' })).status, 404, 'an admin of another organisation');
    const after = await call(users.ria, 'GET', path);
    assert.strictEqual(after.json.status, 'submitted');
    assert.strictEqual(after.json.title, 'Office chairs');
  });
});
