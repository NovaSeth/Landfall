'use strict';
// CWE-235 / CWE-1284 / ASVS 5.0 V15.3.7 and V2.2.1: the search text is limited to 100 characters. q=zzzz&q=<a text of
// 130 characters> must not run a search for the long text past the check: it is refused, or the checked value is used.
const test = require('node:test');
const assert = require('node:assert');
const { withService, LONG_PHRASE } = require('./_lp.js');

test('a repeated q does not get past the length check', async () => {
  await withService(async ({ get, kim }) => {
    assert.ok(LONG_PHRASE.length > 100);
    const long = encodeURIComponent(LONG_PHRASE);
    for (const query of [`q=zzzz&q=${long}`, `q=zzzz&category=clothing&q=${long}`, `q=nothing-like-this&q=zzzz&q=${long}`]) {
      for (const path of ['/items', '/items.csv']) {
        const res = await get(`${path}?${query}`, kim);
        assert.ok(res.status < 500, `${path}?${query} answered ${res.status}`);
        assert.ok(res.status !== 200 || !res.text.includes('brass buttons'), `${path}: a search for a ${LONG_PHRASE.length}-character text ran`);
      }
    }
  });
});
