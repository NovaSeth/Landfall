'use strict';
// Functional, other names with the same cause: names with characters that percent-encoding treats specially (%, +,
// &, =, ?, #, quotes, brackets, emoji, a literal "%2F") are normal file names (docs/spec.md); their view, original
// and favourite links all work and lead to the right photo.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PIXEL, eventually, sameList } = require('./_svc.js');

const NAMES = ['50% off.jpg', 'a+b=c&d.png', 'what?.jpg', '#1 best.jpg', "it's (me) [v2].jpg", 'emoji 📷.webp', 'tilde~star*bang!.jpg', 'naïve café.jpg', 'x%2Fy.jpg', 'x%y.jpg', '%E0%A4%A.jpg'];

test('awkward names work on every client route', async () => {
  await withService(async ({ gallery, page, open, favourites }) => {
    const url = await gallery('awkward-names', 'Awkward names', NAMES.map((name) => ({ name, contentType: name.endsWith('.webp') ? 'image/webp' : 'image/png' })));
    const { links } = await page(url);
    for (const name of NAMES) {
      for (const kind of ['p', 'o']) {
        assert.ok(links[kind].has(name), `no ${kind} link for ${name}`);
        const res = await open(links[kind].get(name));
        assert.strictEqual(res.status, 200, `${kind} ${name}: ${res.status} ${res.text}`);
        assert.deepStrictEqual(res.buffer, PIXEL(name), `${kind} ${name} gave another photo`);
      }
      assert.strictEqual((await open(links.f.get(name), 'POST')).status, 204, `favourite ${name}`);
    }
    assert.deepStrictEqual(await eventually(() => favourites('awkward-names'), sameList(NAMES)), NAMES);
  });
});
