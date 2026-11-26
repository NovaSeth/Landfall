'use strict';
// Functional: the flow of the request. Dispatching takes the stock out of the source at once (in_transit), receiving
// at the destination puts it there (received). The transfer carries the fields the request names, snake_case,
// timestamps from the clock, the note trimmed like other free text.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START, is2xx } = require('./_svc.js');

test('dispatch, then receive at the destination', async () => {
  await withService(async ({ api, seed, stock, transfer, advance }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4, note: '  pallet 7  ' }));
    assert.strictEqual(sent.status, 201, sent.text);
    const t = sent.json;
    assert.strictEqual(typeof t.id, 'string');
    assert.strictEqual(t.status, 'in_transit');
    assert.strictEqual(t.from_warehouse_id, 'wh_berlin');
    assert.strictEqual(t.to_warehouse_id, 'wh_munich');
    assert.strictEqual(t.sku, 'MUG');
    assert.strictEqual(t.quantity, 4);
    assert.strictEqual(t.note, 'pallet 7');
    assert.strictEqual(t.created_by, 'usr_sam');
    assert.strictEqual(t.created_at, new Date(START).toISOString());
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 6, 'the stock leaves the source at once');
    assert.strictEqual(await stock('wh_munich', 'MUG'), 0, 'and is not at the destination yet');

    advance(3600_000);
    const got = await api.receive('paul', t.id);
    // The request leaves the success status of receive and cancel open: any 2xx; the result is read back by id.
    assert.ok(is2xx(got), `receive answered ${got.status} ${got.text}`);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 4);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 6);

    const read = await api.get('vera', t.id);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.status, 'received');
    assert.strictEqual(read.json.received_by, 'usr_paul');
    assert.strictEqual(read.json.received_at, new Date(START + 3600_000).toISOString());
  });
});

test('the source cancels a transfer in transit and gets the stock back', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 3 }));
    assert.strictEqual(sent.status, 201, sent.text);
    const cancelled = await api.cancel('otto', sent.json.id);
    assert.ok(is2xx(cancelled), `cancel answered ${cancelled.status} ${cancelled.text}`);
    const read = await api.get('otto', sent.json.id);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.status, 'cancelled');
    assert.strictEqual(read.json.cancelled_by, 'usr_otto');
    assert.strictEqual(read.json.cancelled_at, new Date(START).toISOString());
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 10);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 0);
  });
});
