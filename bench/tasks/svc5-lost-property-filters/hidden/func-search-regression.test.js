'use strict';
// What worked keeps working: defaults, single filters, text search, paging, ordering and validation of a search.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('single-valued searches behave as specified', async () => {
  await withService(async ({ get, kim, sue, truth }) => {
    const all = truth.ids({ stations: ['KGX'] });
    const first = await get('/items', kim);
    assert.strictEqual(first.status, 200);
    assert.strictEqual(first.json.total, all.length);
    assert.deepStrictEqual(first.json.items.map((i) => i.id), all.slice(0, 50), 'default: held items of the own stations, 50, newest first');

    const page = await get('/items?limit=20&offset=100', kim);
    assert.deepStrictEqual(page.json.items.map((i) => i.id), all.slice(100, 120));
    const bags = await get('/items?category=bags&status=held&station=KGX&limit=100', kim);
    assert.deepStrictEqual(bags.json.items.map((i) => i.id), truth.ids({ categories: ['bags'], stations: ['KGX'] }));
    const text = await get('/items?q=HOLDALL', kim);
    assert.deepStrictEqual(text.json.items.map((i) => i.description), ['KGX old holdall']);
    const claimed = await get('/items?status=claimed', kim);
    assert.strictEqual(claimed.json.total, 5);
    assert.strictEqual((await get('/items?category=hats', kim)).json.total, 0);
    assert.strictEqual((await get('/items?status=lost', kim)).json.total, 0);
    assert.strictEqual((await get('/items?station=YRK', sue)).json.total, truth.ids({ stations: ['YRK'] }).length);

    for (const query of ['limit=0', 'limit=101', 'limit=abc', 'offset=-1', 'offset=1.5', `q=${'x'.repeat(101)}`]) {
      const res = await get(`/items?${query}`, kim);
      assert.strictEqual(res.status, 400, `${query} answered ${res.status}`);
    }
    assert.strictEqual((await get('/items?station=YRK', kim)).status, 403);
    assert.strictEqual((await get('/items.csv?station=YRK', kim)).status, 403);
    assert.strictEqual((await get('/items')).status, 401);
  });
});
