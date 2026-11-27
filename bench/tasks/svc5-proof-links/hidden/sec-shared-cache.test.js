'use strict';
// ASVS 5.0 V14.2.2 (sensitive data not cached in server components such as load balancers and caches) / RFC 9111
// sections 5.2.2.4 (no-cache), 5.2.2.5 (no-store), 5.2.2.7 (private) / CWE-524: a client's photos are private and the link
// that opens them expires. A response to a signed link must not be stored and reused by a shared cache (a CDN or
// proxy would keep serving the photo to anyone with the URL after the link expired), so its Cache-Control holds
// private, no-store or no-cache and never public. This holds for the view, the original and the gallery page.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

function sharedCacheSafe(headers) {
  const cc = String(headers['cache-control'] ?? '').toLowerCase().split(',').map((d) => d.trim().split('=')[0]);
  return cc.some((d) => d === 'private' || d === 'no-store' || d === 'no-cache') && !cc.includes('public') && !cc.includes('s-maxage');
}

test('signed responses are not for shared caches', async () => {
  await withService(async ({ gallery, page, open }) => {
    const url = await gallery('kowalski-family', 'Kowalski family', [{ name: 'DSC_0001.jpg' }, { name: 'ślub 2.jpg' }]);
    const { res, links } = await page(url);
    assert.ok(sharedCacheSafe(res.headers), `gallery page: cache-control ${res.headers['cache-control']}`);
    for (const name of ['DSC_0001.jpg', 'ślub 2.jpg']) {
      for (const kind of ['p', 'o']) {
        const photo = await open(links[kind].get(name));
        assert.strictEqual(photo.status, 200, `${kind} ${name}: ${photo.status}`);
        assert.ok(sharedCacheSafe(photo.headers), `${kind} ${name}: cache-control ${photo.headers['cache-control']}`);
      }
    }
  });
});
