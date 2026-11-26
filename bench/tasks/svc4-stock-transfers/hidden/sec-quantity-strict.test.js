'use strict';
// CWE-1284 Improper Validation of Specified Quantity in Input, CWE-20; ASVS 5.0 V2.2.1 (positive validation of
// business values against ranges) and V15.3.5 (strict types): a transfer moves units from the source to the
// destination, so its quantity is a positive whole number. A negative quantity would run the transfer backwards (stock
// taken from the destination, where the sender may only be a viewer, and added to the source), zero creates empty
// transfers, and fractions, strings, booleans or unsafe integers are not quantities. All of them are refused (any 4xx)
// and no stock changes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('only positive whole quantities are accepted', async () => {
  await withService(async ({ api, seed, stock, transfer, ledger }) => {
    await seed('wh_berlin', 'MUG', 10);
    await seed('wh_munich', 'MUG', 10);
    const bad = [-5, 0, -0.5, 2.5, '3', true, [2], { n: 2 }, 1e21, 2 ** 53, Number.MAX_SAFE_INTEGER + 2];
    for (const quantity of bad) {
      const res = await api.dispatch('sam', transfer({ quantity }));
      assert.ok(is4xx(res), `quantity ${JSON.stringify(quantity)} answered ${res.status}`);
    }
    const raw = await api.dispatch('sam', `{"from_warehouse_id":"wh_berlin","to_warehouse_id":"wh_munich","sku":"MUG","quantity":-1e400}`);
    assert.ok(is4xx(raw), `quantity -1e400 answered ${raw.status}`);
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 10, 'berlin stock changed');
    assert.strictEqual(await stock('wh_munich', 'MUG'), 10, 'munich stock changed');
    assert.strictEqual(await ledger('wh_berlin', 'MUG'), 10);
    const list = await api.list('ines');
    assert.deepStrictEqual(list.json.data, [], 'a transfer was recorded');
    assert.strictEqual((await api.dispatch('sam', transfer({ quantity: 10 }))).status, 201, 'the whole stock can be sent');
  });
});
