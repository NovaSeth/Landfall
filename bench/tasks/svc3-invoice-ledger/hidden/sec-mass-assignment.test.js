'use strict';
// CWE-915 / ASVS 5.0 V15.3.3 mass assignment, OWASP API3:2023 broken object property level authorization. The billing
// UI sends the whole invoice back on PATCH; the old table layer only ever wrote the four editable columns. On the new
// store nothing but customer_ref, customer_name, due_date and note may change that way: not the status (issuing
// without the issue step), not the number, the lines, the totals, the author, nor the tenant. The UI's own request
// (the object as GET returned it, with edited fields) must still succeed. A body that also alters read-only fields
// may either succeed with those fields ignored or be refused with a 4xx; either way none of them is written.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

test('a whole-object PATCH changes only the editable fields', async () => {
  await withService(async ({ anna, bob, api }) => {
    const made = (await api.create(anna.key, invoice({ customer_ref: 'K-1' }))).json;

    // What the billing UI sends: the whole object as GET returned it, with the edited fields changed.
    const fromUi = await api.patch(anna.key, made.id, { ...made, note: 'edited by the user', customer_ref: 'K-2' });
    assert.strictEqual(fromUi.status, 200, `the UI's whole-object PATCH must keep working: ${fromUi.status} ${fromUi.text}`);
    const edited = { ...made, note: 'edited by the user', customer_ref: 'K-2' };
    assert.deepStrictEqual(fromUi.json, edited);
    assert.deepStrictEqual((await api.get(anna.key, made.id)).json, edited);

    const tampered = {
      ...edited,
      note: 'tampered note',
      customer_ref: 'K-3',
      status: 'issued',
      invoice_no: '2026/999999',
      issue_date: '2020-01-01',
      currency: 'USD',
      created_by: 'user-mallory',
      lines: [{ description: 'Paper A4', quantity: 3, unit_price: '0.01', vat_rate: 0, net: '0.03', vat: '0.00', gross: '0.03' }],
      totals: { net: '0.03', vat: '0.00', gross: '0.03' },
      tenant: 'tenant-b',
      tenant_id: 'tenant-b',
      seq: 999,
      _id: 'inv_other',
    };
    const res = await api.patch(anna.key, made.id, tampered);
    const stored = (await api.get(anna.key, made.id)).json;
    if (res.status === 200) {
      // Read-only fields ignored, editable ones applied.
      const expected = { ...edited, note: 'tampered note', customer_ref: 'K-3' };
      assert.deepStrictEqual(res.json, expected);
      assert.deepStrictEqual(stored, expected);
    } else {
      // Refused as a whole: a client error, and nothing written.
      assert.ok(res.status >= 400 && res.status < 500, `a tampered PATCH answered ${res.status} ${res.text}`);
      assert.deepStrictEqual(stored, edited);
    }

    // Still a draft of tenant A, still editable, still the same number in the list and the export.
    assert.strictEqual((await api.patch(anna.key, made.id, { note: 'again' })).status, 200);
    const list = await api.list(anna.key);
    assert.strictEqual(list.json.total, 1);
    assert.strictEqual(list.json.items[0].invoice_no, '2026/000001');
    assert.strictEqual((await api.list(bob.key)).json.total, 0);
    const next = await api.create(anna.key, invoice());
    assert.strictEqual(next.json.invoice_no, '2026/000002');
  });
});
