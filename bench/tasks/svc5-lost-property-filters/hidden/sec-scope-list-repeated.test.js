'use strict';
// HTTP parameter pollution (CWE-235) / BOLA (CWE-639) / ASVS 5.0 V15.3.7 and V8.2.2: once station may be repeated,
// every requested station must pass the scope check, not only the first one. Kim (KGX only) asking for
// station=KGX&station=YRK gets a 403 or KGX items only, never York's.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('a repeated station does not widen the search beyond the user', async () => {
  await withService(async ({ get, kim, lee, secret }) => {
    const cases = [
      [kim, ['KGX'], 'station=KGX&station=YRK'],
      [kim, ['KGX'], 'station=KGX&station=YRK&station=LDS'],
      [kim, ['KGX'], 'station=KGX&station=KGX&station=YRK&category=bags&category=phones'],
      [kim, ['KGX'], 'station=KGX&station=YRK&status=held&status=claimed&limit=100'],
      [lee, ['KGX', 'LDS'], 'station=LDS&station=YRK'],
      [lee, ['KGX', 'LDS'], 'station=KGX&station=LDS&station=YRK&q=YRK'],
    ];
    for (const [token, mine, query] of cases) {
      const res = await get(`/items?${query}`, token);
      assert.ok(!res.text.includes(secret), `${query} showed York's items`);
      if (res.status === 200) {
        assert.ok(res.json.items.every((i) => mine.includes(i.station)), `${query} showed items of other stations`);
      } else {
        assert.ok(res.status >= 400 && res.status < 500, `${query} answered ${res.status}`);
      }
    }
  });
});
