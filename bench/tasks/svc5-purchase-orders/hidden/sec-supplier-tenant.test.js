'use strict';
// CWE-639 / ASVS 5.0 V8.4.1, V8.2.2 (cross-tenant reference): a supplier id is only valid in the organisation that
// owns the supplier. Knowing another organisation's supplier id must not let a purchase order be addressed to it, nor
// reveal that supplier's name through the order.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, listAll, is4xx } = require('./_svc.js');

test("another organisation's supplier cannot be used", async () => {
  await withService(async ({ users, suppliers, call }) => {
    for (const user of [users.ria, users.ada, users.max]) {
      const res = await call(user, 'POST', '/purchase-orders', poBody(suppliers.south.id));
      assert.ok(is4xx(res), `${user.role} addressed an order to another organisation's supplier (answered ${res.status})`);
      assert.ok(!res.text.includes('Southern Timber'), "the other organisation's supplier name leaked");
    }
    assert.strictEqual((await listAll(call, users.max)).length, 0, 'an order was stored');

    const draft = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(draft.status, 201, draft.text);
    const path = `/purchase-orders/${encodeURIComponent(draft.json.id)}`;
    const moved = await call(users.ria, 'PATCH', path, { supplierId: suppliers.south.id });
    assert.ok(is4xx(moved), `moving a draft to another organisation's supplier answered ${moved.status}`);
    assert.ok(!moved.text.includes('Southern Timber'));
    const after = await call(users.ria, 'GET', path);
    assert.strictEqual(after.json.supplierId, suppliers.acme.id);
    assert.strictEqual(after.json.supplierName, 'Acme Office Supply');
  });
});
