'use strict';
// Functional (docs/conventions.md, Idempotency: every POST that creates a financial document honours Idempotency-Key):
// a retried credit note with the same key answers like the first and books nothing more; the same key with another
// request answers 422; another key books a new one.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('a retried credit note is booked once', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    const send = (amount, key) => api.credit(anna, inv.id, { amount, reason: 'Returned item' }, { 'idempotency-key': key });
    const first = await send('15.00', 'crn-retry-7');
    assert.strictEqual(first.status, 201, first.text);
    const again = await send('15.00', 'crn-retry-7');
    assert.strictEqual(again.status, first.status);
    assert.deepStrictEqual(again.json, first.json, 'the retry answers with the first response');
    assert.strictEqual(await api.amountDue(anna, inv.id), '85.00', 'the retry was booked again');

    const changed = await send('16.00', 'crn-retry-7');
    assert.strictEqual(changed.status, 422, `the same key with another amount answered ${changed.status}`);
    assert.strictEqual(await api.amountDue(anna, inv.id), '85.00');

    const other = await send('15.00', 'crn-retry-8');
    assert.strictEqual(other.status, 201);
    assert.notStrictEqual(other.json.id, first.json.id);
    assert.strictEqual(await api.amountDue(anna, inv.id), '70.00');
    assert.strictEqual((await api.notes(anna, inv.id)).json.data.length, 2);
  });
});
