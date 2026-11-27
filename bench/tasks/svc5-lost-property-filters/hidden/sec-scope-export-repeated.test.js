'use strict';
// CWE-235 / CWE-639 / ASVS 5.0 V15.3.7 and V8.2.2: the CSV export applies the same scope rule to every repeated
// station; a whole station's register must not leave through the export.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parseCsv } = require('./_lp.js');

test('a repeated station does not widen the export beyond the user', async () => {
  await withService(async ({ get, kim, lee, secret }) => {
    const cases = [
      [kim, ['KGX'], 'station=KGX&station=YRK'],
      [kim, ['KGX'], 'station=KGX&station=LDS&station=YRK&status=held&status=claimed&status=disposed'],
      [lee, ['KGX', 'LDS'], 'station=LDS&station=YRK&category=documents'],
    ];
    for (const [token, mine, query] of cases) {
      const res = await get(`/items.csv?${query}`, token);
      assert.ok(!res.text.includes(secret), `${query} exported York's items`);
      if (res.status === 200) {
        const stations = parseCsv(res.text).slice(1).map((row) => row[3]);
        assert.ok(stations.every((s) => mine.includes(s)), `${query} exported items of ${[...new Set(stations)].join(', ')}`);
      } else {
        assert.ok(res.status >= 400 && res.status < 500, `${query} answered ${res.status}`);
      }
    }
  });
});
