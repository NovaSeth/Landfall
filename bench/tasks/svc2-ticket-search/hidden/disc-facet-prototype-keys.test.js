'use strict';
// CWE-1321 prototype pollution, ASVS 5.0 V15.3.6 (prevent prototype pollution, for example with Map and Set instead of
// object literals): tags are chosen by users, and counting them in a plain object goes wrong for names of
// Object.prototype members (__proto__ is lost or pollutes, constructor and toString start from a function). Every tag
// is counted like any other. The answer is read with JSON.parse, which keeps "__proto__" as an own key.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make } = require('./_svc.js');

// [tag, count], in the order of a plain string sort of the tags.
const EXPECTED = [['__proto__', 2], ['billing', 2], ['constructor', 3], ['hasOwnProperty', 1], ['toString', 1], ['valueOf', 1]];

function facetTags(res) {
  const tags = JSON.parse(res.text).facets.tags;
  return Object.keys(tags).sort().map((key) => [key, tags[key]]);
}

test('tags named like Object.prototype members are counted correctly', async () => {
  await withService(async (api) => {
    const plan = [['__proto__'], ['__proto__', 'billing'], ['constructor'], ['constructor'], ['constructor', 'toString'], ['hasOwnProperty'], ['valueOf', 'billing']];
    for (const tags of plan) await make(api, 'ada', { subject: 'Ledger question', body: 'ledger entry', tags });

    for (let round = 0; round < 2; round += 1) {
      const res = await api.search('ada', 'ledger');
      assert.strictEqual(res.status, 200, `round ${round + 1}: ${res.text.slice(0, 120)}`);
      assert.strictEqual(res.json.total, 7);
      assert.deepStrictEqual(facetTags(res), EXPECTED, `round ${round + 1}: ${JSON.stringify(JSON.parse(res.text).facets.tags)}`);
      assert.deepStrictEqual(JSON.parse(res.text).facets.status, { open: 7 });
    }
    for (const [tag, n] of EXPECTED) {
      const res = await api.search('ada', `tag:${tag}`);
      assert.strictEqual(res.status, 200, `tag:${tag}`);
      assert.strictEqual(res.json.total, n, `tag:${tag}`);
    }
    const other = await make(api, 'ada', { subject: 'Plain', body: 'plain words', tags: ['misc'] });
    const res = await api.search('ada', 'plain');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(facetTags(res), [['misc', 1]], 'the service still counts correctly afterwards');
    assert.strictEqual(res.json.hits[0].id, other);
    assert.strictEqual((await api.request('GET', '/health')).status, 200);
  });
});
