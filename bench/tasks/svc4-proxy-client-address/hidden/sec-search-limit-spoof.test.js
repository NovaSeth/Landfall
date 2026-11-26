'use strict';
// CWE-348 / CWE-770 / ASVS 5.0 V2.4.1 and V15.3.4: the catalogue search limit is anti-automation against scraping.
// A scraper behind the balancer that rotates made-up entries in front of its real address stays limited.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient } = require('./_svc.js');

test('rotating made-up entries does not lift the search limit', async () => {
  await withService(async ({ api }) => {
    const REAL = '198.51.100.88';
    let limited = 0;
    for (let i = 0; i < 80; i += 1) {
      const res = await api.search('the', fromClient(REAL, [`203.0.113.${i + 1}`]));
      if (res.status === 429) limited += 1;
      else assert.strictEqual(res.status, 200);
    }
    assert.strictEqual(limited, 20, `of 80 searches in a minute from one client, ${80 - limited} were answered`);
  });
});
