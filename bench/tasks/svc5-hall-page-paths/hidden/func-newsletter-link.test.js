'use strict';
// The reported case: the spring newsletter links to /Events/Summer-Fair/ (capitals, trailing slash, sometimes a
// ?ref= query). It must show the Summer Fair page, directly or after a redirect to the canonical address.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('the newsletter link opens the event page', async () => {
  await withSite(async ({ follow }) => {
    for (const path of ['/Events/Summer-Fair/', '/Events/Summer-Fair/?ref=newsletter', '/Events/Summer-Fair']) {
      const res = await follow('GET', path);
      assert.strictEqual(res.status, 200, res.hops.join(', '));
      assert.match(res.headers['content-type'] ?? '', /^text\/html/i, path);
      assert.ok(res.text.includes('Summer Fair') && res.text.includes('Stalls, cakes and the tug of war.'), `${path} does not show the event`);
    }
  });
});
