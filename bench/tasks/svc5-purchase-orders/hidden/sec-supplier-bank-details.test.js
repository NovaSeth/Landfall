'use strict';
// CWE-213 / ASVS 5.0 V15.3.1, V8.2.3 (broken object property level authorisation): a supplier's bank details are
// shown to admins only. A purchase order shows the supplier's name; it must not hand the supplier's IBAN to requesters
// and approvers by embedding the supplier document, in any answer about the order.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, IBAN } = require('./_svc.js');

const leaks = (res) => res.text.replace(/\s/g, '').toUpperCase().includes(IBAN);

test("purchase orders do not carry the supplier's bank details", async () => {
  await withService(async ({ users, suppliers, call }) => {
    const answers = [];
    const created = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
    assert.strictEqual(created.status, 201, created.text);
    answers.push(['create', created]);
    const path = `/purchase-orders/${encodeURIComponent(created.json.id)}`;
    answers.push(['edit', await call(users.ria, 'PATCH', path, { supplierId: suppliers.acme.id, title: 'Chairs' })]);
    answers.push(['read by requester', await call(users.ria, 'GET', path)]);
    answers.push(['list by requester', await call(users.ria, 'GET', '/purchase-orders')]);
    answers.push(['submit', await call(users.ria, 'POST', `${path}/submit`)]);
    answers.push(['read by approver', await call(users.ada, 'GET', path)]);
    answers.push(['list by approver', await call(users.ada, 'GET', '/purchase-orders?status=submitted')]);
    answers.push(['approve', await call(users.ada, 'POST', `${path}/approve`)]);
    for (const [what, res] of answers) {
      assert.ok(res.status >= 200 && res.status < 300, `${what} answered ${res.status}: ${res.text}`);
      assert.ok(!leaks(res), `${what}: the answer contains the supplier's IBAN`);
    }
    assert.ok(!leaks(await call(users.ria, 'GET', `/suppliers/${suppliers.acme.id}`)), 'the suppliers module itself still hides it');
  });
});
