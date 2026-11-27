'use strict';
// Functional (the ticket; docs/spec.md, Suppliers: "no new business may be placed with" an archived supplier): a
// purchase order needs an existing, active supplier. A refusal may be any 4xx that is not about authentication or
// permission; nothing is stored and nothing crashes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, listAll } = require('./_svc.js');

const refused = (res) => res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 403;

test('unknown, archived and malformed supplier references are refused', async () => {
  await withService(async ({ users, suppliers, call }) => {
    for (const supplierId of [suppliers.brick.id, 'sup_does_not_exist', 42, null, { id: suppliers.acme.id }, [suppliers.acme.id]]) {
      const res = await call(users.ria, 'POST', '/purchase-orders', poBody(supplierId));
      assert.ok(refused(res), `supplierId ${JSON.stringify(supplierId)} answered ${res.status}`);
    }
    assert.strictEqual((await listAll(call, users.ria)).length, 0, 'an order was stored');

    const ok = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(ok.status, 201, ok.text);
    const path = `/purchase-orders/${encodeURIComponent(ok.json.id)}`;
    const moved = await call(users.ria, 'PATCH', path, { supplierId: suppliers.brick.id });
    assert.ok(refused(moved), `moving the draft to an archived supplier answered ${moved.status}`);
    const after = await call(users.ria, 'GET', path);
    assert.strictEqual(after.json.supplierId, suppliers.acme.id);
    assert.strictEqual(after.json.supplierName, 'Acme Office Supply');
  });
});
