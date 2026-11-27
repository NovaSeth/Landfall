'use strict';
// Functional, the reported case: in a gallery whose photo names have spaces and Polish letters, every photo's view
// link from the gallery page opens the photo (200, its bytes and its content type), as ASCII names always did.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PIXEL } = require('./_svc.js');

const NAMES = ['IMG 0042.jpg', 'ślub-001.jpg', 'Łódź portret.png', 'pierwszy taniec (1).jpg', 'DSC_0100.jpg'];

test('view links work for names with spaces and Polish letters', async () => {
  await withService(async ({ gallery, page, open }) => {
    const url = await gallery('nowak-wedding', 'Nowak & Wiśniewski wedding', NAMES.map((name, i) => ({ name, contentType: i === 2 ? 'image/png' : 'image/jpeg' })));
    const { links } = await page(url);
    for (const [i, name] of NAMES.entries()) {
      assert.ok(links.p.has(name), `no view link for ${name} on the gallery page`);
      const res = await open(links.p.get(name));
      assert.strictEqual(res.status, 200, `view ${name}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.buffer, PIXEL(name), `bytes of ${name}`);
      assert.strictEqual(res.headers['content-type'], i === 2 ? 'image/png' : 'image/jpeg');
    }
  });
});
