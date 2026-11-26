'use strict';
// Functional: the movement ledger of docs/api-conventions.md. Every stock change writes a movement for that warehouse
// and SKU, so summing a warehouse's movements always gives its stock, after dispatches, receipts and cancellations.
// How the movements of a transfer are labelled is left open; only their sum per warehouse is checked.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('movements add up to the stock at both ends', async () => {
  await withService(async ({ api, seed, stock, ledger, transfer }) => {
    await seed('wh_berlin', 'MUG', 20);
    const a = await api.dispatch('sam', transfer({ quantity: 5 }));
    const b = await api.dispatch('sam', transfer({ quantity: 4 }));
    const c = await api.dispatch('sam', transfer({ quantity: 3 }));
    assert.deepStrictEqual([a.status, b.status, c.status], [201, 201, 201]);
    assert.ok(is2xx(await api.receive('paul', a.json.id)));
    assert.ok(is2xx(await api.cancel('sam', b.json.id)));
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 12);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 5);
    assert.strictEqual(await ledger('wh_berlin', 'MUG'), 12, 'berlin ledger');
    assert.strictEqual(await ledger('wh_munich', 'MUG'), 5, 'munich ledger');
  });
});
