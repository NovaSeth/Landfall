'use strict';
// CWE-915 / ASVS 5.0 V15.3.3 (mass assignment): status, total, requester, decision, organisation and timestamps are
// the service's to set. Sent in a create or edit body they are either refused (4xx, nothing changed) or ignored; they
// must never take effect.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, TOTAL, listAll, is2xx, is4xx } = require('./_svc.js');

const FORGED = {
  status: 'approved',
  requestedBy: 'u-rob',
  decidedBy: 'u-ada',
  decidedAt: '2026-11-01T00:00:00.000Z',
  decisionNote: 'looks fine',
  submittedAt: '2026-11-01T00:00:00.000Z',
  total: { currency: 'EUR', minor: 1 },
  supplierName: 'Totally Legit Ltd',
  orgId: 'org-south',
  createdAt: '2020-01-01T00:00:00.000Z',
};

async function expectUntouched(call, users, path, total = TOTAL) {
  const read = await call(users.ria, 'GET', path);
  assert.strictEqual(read.status, 200, `the requester can no longer read the order (${read.status})`);
  const po = read.json;
  assert.strictEqual(po.status, 'draft', `status became ${po.status}`);
  assert.deepStrictEqual(po.total, total, 'the total was taken from the body');
  assert.strictEqual(po.supplierName, 'Acme Office Supply');
  assert.ok(!po.decidedBy, 'decidedBy was taken from the body');
  assert.ok(!po.submittedAt, 'submittedAt was taken from the body');
  assert.notStrictEqual(po.createdAt, FORGED.createdAt);
  assert.strictEqual((await call(users.rob, 'GET', path)).status, 404, 'the order now belongs to another requester');
  assert.strictEqual((await call(users.sia, 'GET', path)).status, 404, 'the order moved to another organisation');
  assert.strictEqual((await call(users.ada, 'POST', `${path}/approve`)).status, 409, 'an unsubmitted order could be approved');
}

test('server-owned fields cannot be set on create', async () => {
  await withService(async ({ users, suppliers, call }) => {
    const res = await call(users.ria, 'POST', '/purchase-orders', { ...poBody(suppliers.acme.id), ...FORGED, id: 'po_chosen' });
    if (is4xx(res)) {
      assert.strictEqual((await listAll(call, users.ada)).length, 0, 'refused, but stored');
      return;
    }
    assert.strictEqual(res.status, 201, res.text);
    assert.notStrictEqual(res.json.id, 'po_chosen', 'the client chose the id');
    assert.strictEqual(res.json.status, 'draft');
    await expectUntouched(call, users, `/purchase-orders/${encodeURIComponent(res.json.id)}`);
  });
});

test('server-owned fields cannot be set by an edit', async () => {
  await withService(async ({ users, suppliers, call }) => {
    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/purchase-orders/${encodeURIComponent(created.json.id)}`;
    for (const body of [{ status: 'approved' }, { ...FORGED, title: 'Office chairs' }, { total: { currency: 'EUR', minor: 1 } }]) {
      const res = await call(users.ria, 'PATCH', path, body);
      assert.ok(is2xx(res) || is4xx(res), `edit answered ${res.status}`);
      await expectUntouched(call, users, path);
    }
    assert.strictEqual((await call(users.ria, 'POST', `${path}/submit`)).status, 200, 'the order still follows its lifecycle');
  });
});
