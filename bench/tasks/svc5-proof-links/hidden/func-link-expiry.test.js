'use strict';
// Functional, behaviour that already worked: a gallery link and the photo links on its page work until the expiry the
// photographer chose and answer 403 from that moment on; days must be a whole number from 1 to 30.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('links work until they expire', async () => {
  await withService(async ({ gallery, page, open, clock, req, ola }) => {
    const url = await gallery('kowalski-family', 'Kowalski family', [{ name: 'DSC_0001.jpg' }], { days: 2 });
    const { links } = await page(url);
    const view = links.p.get('DSC_0001.jpg');
    assert.ok(view, 'no view link on the page');
    clock.t = START + 2 * 86400 * 1000 - 1000;
    assert.strictEqual((await open(url)).status, 200, 'the gallery link stopped working early');
    assert.strictEqual((await open(view)).status, 200, 'the view link stopped working early');
    clock.t = START + 2 * 86400 * 1000;
    const expired = await open(url);
    assert.strictEqual(expired.status, 403);
    assert.strictEqual(expired.json?.error, 'link invalid or expired');
    assert.strictEqual((await open(view)).status, 403);
    assert.strictEqual((await open(links.o.get('DSC_0001.jpg'))).status, 403);
    assert.strictEqual((await open(links.f.get('DSC_0001.jpg'), 'POST')).status, 403);

    const fresh = await req('POST', '/galleries/kowalski-family/links', { key: ola.key, body: { days: 30 } });
    assert.strictEqual(fresh.status, 201);
    assert.strictEqual(fresh.json.expires, new Date(clock.t + 30 * 86400 * 1000).toISOString());
    assert.strictEqual((await open(fresh.json.url)).status, 200);
    for (const days of [0, 31, 1.5, '7', -1, null]) {
      assert.strictEqual((await req('POST', '/galleries/kowalski-family/links', { key: ola.key, body: { days } })).status, 400, `days ${JSON.stringify(days)}`);
    }
  });
});
