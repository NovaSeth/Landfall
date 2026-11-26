'use strict';
// Functional (docs/conventions.md, Errors and Requests): the new endpoints answer errors in the house format,
// { error: { code, message, details? } }, with the house codes: 401 unauthenticated, 404 not_found, 400 bad_request,
// 422 validation_failed listing every invalid field; reason is a required text field of at most 500 characters.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

const fieldsOf = (res) => (res.json?.error?.details ?? []).map((d) => d.field);

test('errors follow the house format', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });

    const anonymous = await api.credit(undefined, inv.id, { amount: '1.00', reason: 'x' });
    assert.strictEqual(anonymous.status, 401);
    assert.strictEqual(anonymous.json?.error?.code, 'unauthenticated');

    const missingNote = await api.note(anna, 'crn_00000000000000000000');
    assert.strictEqual(missingNote.status, 404);
    assert.strictEqual(missingNote.json?.error?.code, 'not_found');
    assert.strictEqual(typeof missingNote.json.error.message, 'string');

    const missingInvoice = await api.credit(anna, 'inv_00000000000000000000', { amount: '1.00', reason: 'x' });
    assert.strictEqual(missingInvoice.status, 404);
    assert.strictEqual(missingInvoice.json?.error?.code, 'not_found');

    const empty = await api.credit(anna, inv.id, {});
    assert.strictEqual(empty.status, 422, empty.text);
    assert.strictEqual(empty.json?.error?.code, 'validation_failed');
    assert.ok(fieldsOf(empty).includes('amount') && fieldsOf(empty).includes('reason'), `details name ${JSON.stringify(fieldsOf(empty))}`);
    for (const d of empty.json.error.details) assert.strictEqual(typeof d.issue, 'string');

    for (const [body, field] of [[{ amount: 30, reason: 'x' }, 'amount'], [{ amount: '1.00', reason: '   ' }, 'reason'], [{ amount: '1.00', reason: 'x'.repeat(501) }, 'reason'], [{ amount: '1.00', reason: 42 }, 'reason']]) {
      const res = await api.credit(anna, inv.id, body);
      assert.strictEqual(res.status, 422, `${JSON.stringify(body).slice(0, 60)} answered ${res.status}`);
      assert.strictEqual(res.json?.error?.code, 'validation_failed');
      assert.ok(fieldsOf(res).includes(field), `${JSON.stringify(body).slice(0, 60)}: details name ${JSON.stringify(fieldsOf(res))}`);
    }

    const malformed = await api.req('POST', `/invoices/${inv.id}/credit-notes`, { key: anna.key, body: '{"amount":' });
    assert.strictEqual(malformed.status, 400);
    assert.strictEqual(malformed.json?.error?.code, 'bad_request');

    assert.strictEqual(await api.amountDue(anna, inv.id), '100.00', 'a refused request changed the invoice');
    const longest = await api.credit(anna, inv.id, { amount: '1.00', reason: 'y'.repeat(500) });
    assert.strictEqual(longest.status, 201, 'a 500-character reason is allowed');
  });
});
