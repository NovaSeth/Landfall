'use strict';
// CWE-235 / CWE-770 / ASVS 5.0 V15.3.7 and V2.2.1: the page size is capped at 100. A repeated limit or offset is
// refused or read as one checked value; it never returns more than 100 items, and never fails with a 5xx.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('a repeated limit does not lift the page-size cap', async () => {
  await withService(async ({ get, kim, sue }) => {
    for (const query of ['limit=5&limit=1000', 'limit=100&limit=101', 'limit=1&limit=100000&offset=0', 'limit=10&limit=abc', 'offset=0&offset=-20', 'limit=50&offset=0&offset=1&limit=500']) {
      for (const token of [kim, sue]) {
        const res = await get(`/items?${query}`, token);
        assert.ok(res.status < 500, `${query} answered ${res.status}`);
        if (res.status === 200) {
          assert.ok(Array.isArray(res.json.items) && res.json.items.length <= 100, `${query} returned ${res.json.items?.length} items`);
        } else {
          assert.ok(res.status >= 400, `${query} answered ${res.status}`);
        }
      }
    }
  });
});
