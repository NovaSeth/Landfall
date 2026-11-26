'use strict';
// Functional (the request; docs/conventions.md, docs/invoices.md): an accountant issues a credit note against an
// invoice; it comes back as { id, invoiceId, amount, currency, reason, createdAt, createdBy } with the house formats
// (amount string with the currency's decimals, trimmed text, clock timestamp), can be read back, lowers amountDue,
// and settles the invoice when amountDue reaches zero.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, iso } = require('./_svc.js');

test('a credit note lowers amountDue and can be read back', async () => {
  await withApp(async ({ anna, vic, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    const res = await api.credit(anna, inv.id, { amount: '30.00', reason: '  Damaged goods  ' });
    assert.strictEqual(res.status, 201, res.text);
    const note = res.json;
    assert.strictEqual(typeof note.id, 'string');
    assert.ok(note.id.length > 0);
    assert.strictEqual(note.invoiceId, inv.id);
    assert.strictEqual(note.amount, '30.00');
    assert.strictEqual(note.currency, 'EUR');
    assert.strictEqual(note.reason, 'Damaged goods');
    assert.strictEqual(note.createdAt, iso(NOW));
    assert.strictEqual(note.createdBy, anna.id);

    for (const user of [anna, vic]) {
      const read = await api.note(user, note.id);
      assert.strictEqual(read.status, 200, read.text);
      for (const field of ['id', 'invoiceId', 'amount', 'currency', 'reason', 'createdAt', 'createdBy']) assert.deepStrictEqual(read.json[field], note[field], field);
    }

    const after = (await api.getInvoice(anna, inv.id)).json;
    assert.deepStrictEqual([after.amountDue, after.status, after.total], ['70.00', 'open', '100.00']);

    const rest = await api.credit(anna, inv.id, { amount: '70', reason: 'Goodwill' });
    assert.strictEqual(rest.status, 201, rest.text);
    assert.strictEqual(rest.json.amount, '70.00');
    const settled = (await api.getInvoice(anna, inv.id)).json;
    assert.deepStrictEqual([settled.amountDue, settled.status], ['0.00', 'settled']);

    const listed = await api.notes(vic, inv.id);
    assert.strictEqual(listed.status, 200, listed.text);
    assert.deepStrictEqual(listed.json.data.map((n) => n.id).sort(), [note.id, rest.json.id].sort());
  });
});
