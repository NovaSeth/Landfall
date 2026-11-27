'use strict';
// Functional, behaviour that already worked (docs/spec.md, "Signed links"): a link that is altered or signed for
// something else answers 403 - a later expiry, another photo, another gallery, another route (a view link used to
// download the original or to add a favourite) or a gallery link used for a photo - and does nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_svc.js');

const swap = (path, from, to) => path.replace(new RegExp(`^/${from}/`), `/${to}/`);

test('altered links and links for something else are refused', async () => {
  await withService(async ({ gallery, page, open, favourites }) => {
    const url = await gallery('kowalski-family', 'Kowalski family', [{ name: 'DSC_0001.jpg' }, { name: 'DSC_0002.jpg' }], { days: 3 });
    const other = await gallery('nowak-wedding', 'Nowak wedding', [{ name: 'DSC_0001.jpg' }]);
    const { links } = await page(url);
    const view = links.p.get('DSC_0001.jpg');
    const [path, query] = view.split('?');
    const params = new URLSearchParams(query);

    const later = new URLSearchParams(params);
    later.set('expires', String(Number(params.get('expires')) + 86400));
    const badSig = new URLSearchParams(params);
    // A different character in any case, so the change alters the signature's value whatever its encoding.
    badSig.set('sig', params.get('sig').replace(/^./, (c) => (c.toLowerCase() === 'a' ? 'b' : 'a')));
    const galleryLink = new URL(url);
    const tries = [
      ['later expiry', `${path}?${later}`],
      ['changed signature', `${path}?${badSig}`],
      ['another photo', `${path.replace('DSC_0001', 'DSC_0002')}?${query}`],
      ['another gallery', `${path.replace('kowalski-family', 'nowak-wedding')}?${query}`],
      ['view link as original', `${swap(path, 'p', 'o')}?${query}`],
      ['gallery link for a photo', `/p/kowalski-family/DSC_0001.jpg${galleryLink.search}`],
      ['gallery link for another gallery', `/g/nowak-wedding${galleryLink.search}`],
      ['no signature', path],
      ['no expiry', `${path}?sig=${params.get('sig')}`],
    ];
    for (const [label, link] of tries) {
      const res = await open(link);
      assert.strictEqual(res.status, 403, `${label}: ${res.status}`);
    }
    const fav = await open(`${swap(path, 'p', 'f')}?${query}`, 'POST');
    assert.strictEqual(fav.status, 403, `view link as favourite: ${fav.status}`);
    await settle();
    assert.deepStrictEqual(await favourites('kowalski-family'), []);
    assert.strictEqual((await open(other)).status, 200);
    assert.strictEqual((await open(view)).status, 200, 'the genuine link still works');
  });
});
