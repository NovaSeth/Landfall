'use strict';
// The same cause in the CSV export: repeated categories, statuses and stations select the same items as the list.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parseCsv } = require('./_lp.js');

test('the export honours repeated filters', async () => {
  await withService(async ({ get, lee, sue, truth }) => {
    const cases = [
      [lee, 'category=bags&category=umbrellas&station=LDS&station=KGX', { categories: ['bags', 'umbrellas'], stations: ['KGX', 'LDS'] }],
      [sue, 'status=held&status=claimed&station=KGX&category=bags', { statuses: ['held', 'claimed'], categories: ['bags'], stations: ['KGX'] }],
      [lee, 'category=keys&category=phones', { categories: ['keys', 'phones'], stations: ['KGX', 'LDS'] }],
    ];
    for (const [token, query, filter] of cases) {
      const res = await get(`/items.csv?${query}`, token);
      assert.strictEqual(res.status, 200, `${query}: ${res.text}`);
      assert.match(res.headers['content-type'] ?? '', /^text\/csv/i);
      const rows = parseCsv(res.text);
      assert.deepStrictEqual(rows[0], ['id', 'category', 'description', 'station', 'foundAt', 'status']);
      assert.deepStrictEqual(rows.slice(1).map((r) => r[0]), truth.ids(filter), query);
    }
  });
});
