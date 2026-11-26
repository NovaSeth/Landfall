'use strict';
// Functional: Idempotency-Key on POST /transfers, as docs/api-conventions.md says for every POST that changes stock.
// A repeat with the same key and body gets the first answer and moves nothing; a different body with the key is 422
// idempotency_key_reused; the same key from another user is a different key.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a repeated dispatch with the same key moves the stock once', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const body = transfer({ quantity: 3 });
    const first = await api.dispatch('sam', body, { 'idempotency-key': 'order-4711' });
    assert.strictEqual(first.status, 201, first.text);
    const again = await api.dispatch('sam', body, { 'idempotency-key': 'order-4711' });
    assert.strictEqual(again.status, 201, again.text);
    assert.deepStrictEqual(again.json, first.json, 'the first answer is replayed');
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 7);
    assert.strictEqual((await api.list('sam')).json.data.length, 1);

    const changed = await api.dispatch('sam', transfer({ quantity: 4 }), { 'idempotency-key': 'order-4711' });
    assert.strictEqual(changed.status, 422, changed.text);
    assert.strictEqual(changed.json.error.code, 'idempotency_key_reused');

    const otherUser = await api.dispatch('ines', body, { 'idempotency-key': 'order-4711' });
    assert.strictEqual(otherUser.status, 201, otherUser.text);
    assert.notStrictEqual(otherUser.json.id, first.json.id, "another user's key is a different key");
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 4);
  });
});
