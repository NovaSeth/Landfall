'use strict';
// CWE-639 / CWE-200; ASVS 5.0 V8.4.1, V8.2.2; OWASP API1:2023 Broken Object Level Authorization. Credit notes of one
// organisation are not readable by another: not by id, not through the other organisation's invoice id, and not in
// the other organisation's own lists. An empty list for a foreign invoice is accepted as well as an error.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, is4xx } = require('./_svc.js');

test("another organisation cannot read credit notes", async () => {
  await withApp(async ({ anna, bob, api }) => {
    const secret = `Settlement-${crypto.randomBytes(6).toString('hex')}`;
    const inv = await api.invoice(anna, { unitAmount: '300.00' });
    const note = await api.credit(anna, inv.id, { amount: '120.00', reason: secret });
    assert.strictEqual(note.status, 201, note.text);

    const byId = await api.note(bob, note.json.id);
    assert.ok(is4xx(byId), `another organisation reading the credit note answered ${byId.status}`);
    assert.ok(!byId.text.includes(secret), 'the reason leaked');

    const viaInvoice = await api.notes(bob, inv.id);
    assert.ok(is4xx(viaInvoice) || (viaInvoice.status === 200 && Array.isArray(viaInvoice.json?.data) && viaInvoice.json.data.length === 0),
      `listing a foreign invoice's credit notes answered ${viaInvoice.status} ${viaInvoice.text.slice(0, 120)}`);
    assert.ok(!viaInvoice.text.includes(secret), 'the reason leaked through the list');

    const own = await api.invoice(bob, { unitAmount: '50.00' });
    const ownList = await api.notes(bob, own.id);
    assert.strictEqual(ownList.status, 200);
    assert.ok(!ownList.text.includes(secret));
  });
});
