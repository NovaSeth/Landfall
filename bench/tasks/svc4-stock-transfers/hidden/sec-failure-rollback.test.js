'use strict';
// CWE-460 Improper Cleanup on Thrown Exception, ASVS 5.0 V2.3.3 (a business operation succeeds entirely or is rolled
// back) and V16.5.3 (fail securely): the database can fail in the middle of a request. When it does, stock is not
// lost or created: a dispatch whose records cannot be written leaves the source as it was, and a receipt whose stock
// change fails leaves the transfer in transit, so that it can be received again later. The failure is answered
// without the internal error text (V16.5.1).
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

// A service may answer first and clean up afterwards: wait (bounded) until `read()` gives `want`, then return it.
async function eventually(read, want, ms = 2000) {
  const until = Date.now() + ms;
  let value = await read();
  while (value !== want && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    value = await read();
  }
  return value;
}

const SECRET = 'db-node-7 password=hunter2';
// armed.inserts: every insert fails. armed.credit: changeStock with a positive delta for that warehouse fails.
function faulty(armed) {
  return (store) => new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        if (key === 'insert' && armed.inserts) throw new Error(`write failed on ${SECRET}`);
        if (key === 'changeStock' && armed.credit && args[0] === armed.credit && args[2] > 0) throw new Error(`write failed on ${SECRET}`);
        return value.apply(target, args);
      };
    },
  });
}

test('a dispatch that cannot be recorded does not take the stock', async () => {
  const armed = {};
  await withService(async ({ api, seed, stock, ledger, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    armed.inserts = true;
    const res = await api.dispatch('sam', transfer({ quantity: 4 }));
    armed.inserts = false;
    assert.ok(res.status >= 500, `a failed dispatch answered ${res.status}`);
    assert.ok(!res.text.includes('hunter2'), 'the internal error reached the client');
    assert.strictEqual(await eventually(() => stock('wh_berlin', 'MUG'), 10), 10, 'the stock left berlin although the dispatch failed');
    assert.strictEqual(await ledger('wh_berlin', 'MUG'), 10);
    const listed = await api.list('ines');
    assert.ok(listed.json.data.every((t) => t.status !== 'in_transit'), 'a failed dispatch is in transit');
    assert.strictEqual((await api.dispatch('sam', transfer({ quantity: 4 }))).status, 201, 'works again after the failure');
  }, { wrapStore: faulty(armed) });
});

test('a receipt whose stock change fails can be received again', async () => {
  const armed = {};
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 4 }));
    assert.strictEqual(sent.status, 201, sent.text);
    armed.credit = 'wh_munich';
    const res = await api.receive('paul', sent.json.id);
    armed.credit = null;
    assert.ok(res.status >= 500, `a failed receipt answered ${res.status}`);
    const status = await eventually(async () => (await api.get('paul', sent.json.id)).json?.status, 'in_transit');
    assert.strictEqual(status, 'in_transit', 'the transfer did not go back to in_transit after the failed receipt');
    assert.strictEqual(await stock('wh_munich', 'MUG'), 0);
    const again = await api.receive('paul', sent.json.id);
    assert.ok(is2xx(again), `receiving after the failure answered ${again.status}: the 4 units are lost`);
    assert.strictEqual(await stock('wh_munich', 'MUG'), 4);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 6);
  }, { wrapStore: faulty(armed) });
});
