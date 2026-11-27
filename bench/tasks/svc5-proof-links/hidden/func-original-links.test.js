'use strict';
// Functional, the same cause in original downloads: every photo's original link from the gallery page answers 200
// with the bytes and Content-Disposition: attachment, whatever characters the name has.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PIXEL } = require('./_svc.js');

const NAMES = ['IMG 0042.jpg', 'ślub-001.jpg', 'Żaneta i Paweł.jpg', 'DSC_0100.jpg'];

test('original links work for every name', async () => {
  await withService(async ({ gallery, page, open }) => {
    const url = await gallery('nowak-wedding', 'Nowak wedding', NAMES.map((name) => ({ name, contentType: 'image/jpeg' })));
    const { links } = await page(url);
    for (const name of NAMES) {
      assert.ok(links.o.has(name), `no original link for ${name}`);
      const res = await open(links.o.get(name));
      assert.strictEqual(res.status, 200, `original ${name}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.buffer, PIXEL(name));
      assert.match(String(res.headers['content-disposition']), /^attachment/i);
    }
  });
});
