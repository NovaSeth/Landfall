'use strict';
// CWE-285 / CWE-639, ASVS 5.0 V8.2.1 and V8.2.2: a transfer changes the stock of two warehouses, and roles are per
// warehouse. Stock cannot be sent into a warehouse the sender has no role in (for them it does not exist); only an
// operator of the destination receives, and only an operator of the source cancels. Any refusal is fine; stock and
// status stay as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, is2xx } = require('./_svc.js');

test('no dispatch into a warehouse without a role there', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const res = await api.dispatch('otto', transfer({ quantity: 2 }));
    assert.ok(is4xx(res), `otto (no role in munich) dispatched into munich: ${res.status}`);
    const toHamburg = await api.dispatch('sam', transfer({ to_warehouse_id: 'wh_hamburg', quantity: 2 }));
    assert.ok(is4xx(toHamburg), `sam (no role in hamburg) dispatched into hamburg: ${toHamburg.status}`);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 10);
  });
});

test('only an operator of the destination receives, only one of the source cancels', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    assert.strictEqual(sent.status, 201, sent.text);
    const id = sent.json.id;
    for (const name of ['sam', 'otto', 'vera', 'nora']) {
      const res = await api.receive(name, id);
      assert.ok(is4xx(res), `${name} received in munich (${res.status})`);
    }
    for (const name of ['paul', 'vera', 'nora']) {
      const res = await api.cancel(name, id);
      assert.ok(is4xx(res), `${name} cancelled a berlin dispatch (${res.status})`);
    }
    assert.strictEqual(await stock('wh_munich', 'MUG'), 0);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 6);
    assert.strictEqual((await api.get('sam', id)).json.status, 'in_transit');
    assert.ok(is2xx(await api.receive('paul', id)));
  });
});
