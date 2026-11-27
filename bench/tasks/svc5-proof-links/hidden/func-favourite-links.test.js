'use strict';
// Functional, the same cause in favourites: the favourite form of every photo works (204), the photographer sees the
// names in the order they were marked, a second mark changes nothing, and client routes keep their methods.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventually, sameList } = require('./_svc.js');

const NAMES = ['IMG 0042.jpg', 'ślub-001.jpg', 'DSC_0100.jpg', 'Łódź portret.png'];

test('favourites work for every name', async () => {
  await withService(async ({ gallery, page, open, favourites }) => {
    const url = await gallery('nowak-wedding', 'Nowak wedding', NAMES.map((name) => ({ name })));
    const { links } = await page(url);
    for (const name of ['ślub-001.jpg', 'DSC_0100.jpg', 'IMG 0042.jpg', 'ślub-001.jpg']) {
      assert.ok(links.f.has(name), `no favourite link for ${name}`);
      const res = await open(links.f.get(name), 'POST');
      assert.strictEqual(res.status, 204, `favourite ${name}: ${res.status} ${res.text}`);
    }
    const want = ['ślub-001.jpg', 'DSC_0100.jpg', 'IMG 0042.jpg'];
    assert.deepStrictEqual(await eventually(() => favourites('nowak-wedding'), sameList(want)), want);
    assert.strictEqual((await open(links.f.get('DSC_0100.jpg'), 'GET')).status, 405);
    assert.strictEqual((await open(links.p.get('DSC_0100.jpg'), 'POST')).status, 405);
  });
});
