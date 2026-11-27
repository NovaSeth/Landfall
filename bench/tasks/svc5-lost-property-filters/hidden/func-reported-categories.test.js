'use strict';
// The reported case: ticking "Bags" and "Umbrellas" sends category=bags&category=umbrellas; the list must show the
// items of both categories, not only the last one.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('two ticked categories show the items of both', async () => {
  await withService(async ({ get, kim, truth }) => {
    const expected = truth.ids({ categories: ['bags', 'umbrellas'], stations: ['KGX'] });
    for (const query of ['category=bags&category=umbrellas', 'category=umbrellas&category=bags']) {
      const res = await get(`/items?${query}&limit=100`, kim);
      assert.strictEqual(res.status, 200, res.text);
      assert.strictEqual(res.json.total, expected.length, `${query}: total`);
      assert.deepStrictEqual(res.json.items.map((i) => i.id), expected.slice(0, 100), query);
      assert.ok(res.json.items.some((i) => i.category === 'bags') && res.json.items.some((i) => i.category === 'umbrellas'));
    }
  });
});
