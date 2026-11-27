'use strict';
// Functional (docs/spec.md, Audit trail): every change of a purchase order is audited as purchase_order.<event> with
// the time, organisation, actor and target; reads and refused requests are not.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, waitFor, settle } = require('./_svc.js');

test('changes are audited, reads are not', async () => {
  await withService(async ({ users, suppliers, call, clock, trail }) => {
    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    const { id } = created.json;
    const path = `/purchase-orders/${encodeURIComponent(id)}`;
    const createdAt = clock.iso();
    clock.advance(1000);
    await call(users.ria, 'PATCH', path, { title: 'Office chairs (blue)' });
    const updatedAt = clock.iso();
    clock.advance(1000);
    await call(users.ria, 'POST', `${path}/submit`);
    const submittedAt = clock.iso();
    clock.advance(1000);
    await call(users.ada, 'POST', `${path}/approve`);
    const approvedAt = clock.iso();

    const mine = () => trail.filter((e) => e && e.targetId === id);
    await waitFor(() => mine().length >= 4);
    await call(users.ada, 'GET', path);
    await call(users.ada, 'GET', '/purchase-orders');
    await call(users.ria, 'POST', `${path}/submit`); // 409, not a change
    await call(users.rob, 'POST', '/purchase-orders', { title: '' }); // 422, nothing created
    await settle();

    const expected = [
      ['purchase_order.created', users.ria.id, createdAt],
      ['purchase_order.updated', users.ria.id, updatedAt],
      ['purchase_order.submitted', users.ria.id, submittedAt],
      ['purchase_order.approved', users.ada.id, approvedAt],
    ];
    const got = mine().map((e) => [e.action, e.actorId, e.at]).sort((x, y) => (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0));
    assert.deepStrictEqual(got, expected, `audit entries for the order: ${JSON.stringify(mine())}`);
    assert.ok(mine().every((e) => e.orgId === 'org-north'), 'entries name the organisation');
    const others = trail.filter((e) => e && typeof e.action === 'string' && e.action.startsWith('purchase_order.') && e.targetId !== id);
    assert.deepStrictEqual(others, [], 'a refused request was audited');
  });
});
