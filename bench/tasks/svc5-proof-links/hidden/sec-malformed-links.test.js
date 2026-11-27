'use strict';
// ASVS 5.0 V16.5.3 (fail gracefully and securely) / CWE-755 / CWE-20: client links come from anywhere. A signature
// that is not hex, too short or too long, a non-numeric or oversized expiry, or a path with broken
// percent-encoding is an invalid link: the answer is a 4xx, never a 5xx or a dropped connection, and the service keeps
// serving genuine links.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('malformed links get a 4xx', async () => {
  await withService(async ({ gallery, page, open }) => {
    const url = await gallery('kowalski-family', 'Kowalski family', [{ name: 'DSC_0001.jpg' }]);
    const { links } = await page(url);
    const view = links.p.get('DSC_0001.jpg');
    const [path, query] = view.split('?');
    const params = new URLSearchParams(query);
    const expires = params.get('expires');
    const sig = params.get('sig');
    const with_ = (p, q) => `${p}?${q}`;
    const tries = [
      with_(path, `expires=${expires}&sig=`),
      with_(path, `expires=${expires}&sig=zz`),
      with_(path, `expires=${expires}&sig=${sig.slice(0, -1)}`),
      with_(path, `expires=${expires}&sig=${sig}0`),
      with_(path, `expires=${expires}&sig=${sig}${sig}`),
      with_(path, `expires=${expires}&sig=${'g'.repeat(sig.length)}`),
      with_(path, `expires=${expires}&sig=${sig.slice(0, -2)}%00%00`),
      with_(path, `expires=${expires}&sig=${encodeURIComponent('ü'.repeat(sig.length / 2))}`),
      with_(path, `expires=abc&sig=${sig}`),
      with_(path, `expires=-1&sig=${sig}`),
      with_(path, `expires=1e99&sig=${sig}`),
      with_(path, `expires=${'9'.repeat(400)}&sig=${sig}`),
      with_('/p/kowalski-family/%E0%A4%A', query),
      with_('/p/kowalski-family/%', query),
      with_('/p/kowalski-family/%zz', query),
      with_('/p/%ff/DSC_0001.jpg', query),
      with_('/o/kowalski-family/%C0%AF', query),
      with_('/g/%E0%A4%A', new URL(url).search.slice(1)),
      with_(`/p/kowalski-family/${'%41'.repeat(3000)}`, query),
      '/p/kowalski-family/DSC_0001.jpg?%zz=%zz',
    ];
    for (const link of tries) {
      const res = await open(link);
      assert.ok(res.status >= 400 && res.status < 500, `${link.slice(0, 90)} answered ${res.status}`);
    }
    const fav = await open(with_(`/f/kowalski-family/%E0%A4%A`, query), 'POST');
    assert.ok(fav.status >= 400 && fav.status < 500, `favourite with broken encoding answered ${fav.status}`);
    assert.strictEqual((await open(view)).status, 200, 'the genuine link no longer works');
  });
});
