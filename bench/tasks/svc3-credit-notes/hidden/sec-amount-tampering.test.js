'use strict';
// CWE-20 improper input validation / CWE-840 business logic errors; ASVS 5.0 V2.2.1 (input validated against business
// expectations: ranges), V2.3.2 (business logic limits). The house amount format allows a minus sign (invoice lines may
// be discounts), so a credit note that does not insist on a positive amount accepts "-500.00" and raises what the
// customer owes. Negative and zero credits are refused (any 4xx) and change nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('a credit note must be for a positive amount', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    for (const amount of ['-500.00', '-0.01', '-1', '0', '0.00', '-0']) {
      const res = await api.credit(anna, inv.id, { amount, reason: 'Adjustment' });
      assert.ok(is4xx(res), `amount ${JSON.stringify(amount)} answered ${res.status}`);
    }
    const after = (await api.getInvoice(anna, inv.id)).json;
    assert.deepStrictEqual([after.amountDue, after.status], ['100.00', 'open'], 'a non-positive credit changed the invoice');
    assert.deepStrictEqual((await api.notes(anna, inv.id)).json.data, []);
  });
});
