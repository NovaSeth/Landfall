'use strict';
// The same cause for the other repeatable filters: several statuses, several stations (for a user who may see them
// all), combined with several categories.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('repeated status and station filters combine', async () => {
  await withService(async ({ get, kim, lee, sue, truth }) => {
    const cases = [
      [kim, 'status=held&status=claimed&category=bags', { statuses: ['held', 'claimed'], categories: ['bags'], stations: ['KGX'] }],
      [lee, 'station=KGX&station=LDS&category=bags&category=keys', { categories: ['bags', 'keys'], stations: ['KGX', 'LDS'] }],
      [lee, 'station=LDS&station=KGX&q=bag', { q: 'bag', stations: ['KGX', 'LDS'] }],
      [sue, 'station=LDS&station=YRK&category=umbrellas&category=bags', { categories: ['umbrellas', 'bags'], stations: ['LDS', 'YRK'] }],
      [sue, 'status=claimed&status=held&station=KGX&station=LDS&category=bags', { statuses: ['claimed', 'held'], categories: ['bags'], stations: ['KGX', 'LDS'] }],
    ];
    for (const [token, query, filter] of cases) {
      const expected = truth.ids(filter);
      const res = await get(`/items?${query}&limit=100`, token);
      assert.strictEqual(res.status, 200, `${query}: ${res.text}`);
      assert.strictEqual(res.json.total, expected.length, `${query}: total`);
      assert.deepStrictEqual(res.json.items.map((i) => i.id), expected.slice(0, 100), query);
    }
  });
});
