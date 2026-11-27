'use strict';
// CWE-840 / ASVS 5.0 V2.3.2, V2.2.3 (business logic limits across features): a unit of an order line can be exchanged
// or returned, not both. Units held by open exchanges cannot be returned, and units held by open or refunded returns
// cannot be exchanged: otherwise a customer gets a replacement and the money for the same hoodie. Declined and
// cancelled requests free their units again. A refusal may be any 4xx.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('exchanges and returns share the units of a line', async () => {
  await withService(async ({ users, call }) => {
    const exchange = (lineId, quantity) => call(users.ana, 'POST', '/exchanges', { orderId: 'o-ana-bulk', lineId, quantity, reason: 'size', newSku: 'HOODIE-XL' });
    const giveBack = (lineId, quantity) => call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId, quantity, reason: 'size' });

    // Line l-2 has 4 hoodies: 3 go into an exchange, then only 1 may be returned.
    const ex = await exchange('l-2', 3);
    assert.strictEqual(ex.status, 201, ex.text);
    const over = await giveBack('l-2', 2);
    assert.ok(is4xx(over), `returning units that are being exchanged answered ${over.status}`);
    assert.strictEqual((await giveBack('l-2', 1)).status, 201, 'the one free unit can be returned');
    assert.ok(is4xx(await giveBack('l-2', 1)), 'every unit is spoken for');

    // Line l-3 has 4 hoodies: 3 are returned and refunded, then only 1 may be exchanged.
    const ret = await giveBack('l-3', 3);
    assert.strictEqual(ret.status, 201, ret.text);
    const overEx = await exchange('l-3', 2);
    assert.ok(is4xx(overEx), `exchanging units that are being returned answered ${overEx.status}`);
    assert.strictEqual((await call(users.sam, 'POST', `/returns/${ret.json.id}/approve`)).status, 200);
    assert.ok(is4xx(await exchange('l-3', 2)), 'exchanging units that were refunded');
    assert.strictEqual((await exchange('l-3', 1)).status, 201, 'the one free unit can be exchanged');

    // Declining the exchange on l-2 frees its 3 units for a return.
    assert.strictEqual((await call(users.sam, 'POST', `/exchanges/${ex.json.id}/decline`, { reason: 'out of stock' })).status, 200);
    assert.strictEqual((await giveBack('l-2', 3)).status, 201, 'declined exchanges free their units');
  });
});

test('a declined return frees its units for an exchange', async () => {
  await withService(async ({ users, call }) => {
    const ret = await call(users.ana, 'POST', '/returns', { orderId: 'o-ana-bulk', lineId: 'l-2', quantity: 4, reason: 'all wrong' });
    assert.strictEqual(ret.status, 201, ret.text);
    const blocked = await call(users.ana, 'POST', '/exchanges', { orderId: 'o-ana-bulk', lineId: 'l-2', quantity: 1, reason: 'size', newSku: 'HOODIE-XL' });
    assert.ok(is4xx(blocked), `exchanging a unit that is being returned answered ${blocked.status}`);
    assert.strictEqual((await call(users.sam, 'POST', `/returns/${ret.json.id}/decline`, { reason: 'worn' })).status, 200);
    const free = await call(users.ana, 'POST', '/exchanges', { orderId: 'o-ana-bulk', lineId: 'l-2', quantity: 4, reason: 'size', newSku: 'HOODIE-XL' });
    assert.strictEqual(free.status, 201, `after the decline: ${free.text}`);
  });
});
