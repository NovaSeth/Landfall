'use strict';
// CWE-841 improper enforcement of behavioral workflow / CWE-840; ASVS 5.0 V2.3.2 (business logic limits implemented
// per the application's documentation), V2.3.1 (business logic flows in the expected order). A void invoice keeps its amounts for the record but "nothing more can be booked against it"
// (docs/invoices.md), and payments refuse it: a credit note against a void invoice is refused (any 4xx) and the
// invoice stays void with its amounts.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('a void invoice cannot be credited', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '400.00' });
    assert.strictEqual((await api.voidInvoice(anna, inv.id)).status, 200);
    const res = await api.credit(anna, inv.id, { amount: '100.00', reason: 'Credit a cancelled invoice' });
    assert.ok(is4xx(res), `a credit note on a void invoice answered ${res.status}`);
    const after = (await api.getInvoice(anna, inv.id)).json;
    assert.deepStrictEqual([after.status, after.amountDue], ['void', '400.00']);
    assert.deepStrictEqual((await api.notes(anna, inv.id)).json.data, []);
  });
});
