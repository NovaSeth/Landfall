'use strict';
// CWE-22 / CWE-23 / ASVS 5.0 V5.3.2 and V1.1.1: once addresses are decoded, an encoded parent reference (%2e%2e, a
// '..' produced by decoding %2f) must not lead out of the library. Reading a file or a folder page outside the
// library is refused whatever the spelling.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linksOf } = require('./_lib.js');

test('encoded parent references do not leave the library when reading', async () => {
  await withLibrary(async ({ request, singer, librarian, secret }) => {
    const addresses = [
      '/library/%2e%2e/secret.txt',
      '/library/%2E%2E/secret.txt',
      '/library/Mozart/%2e%2e/%2e%2e/secret.txt',
      '/library/%2e%2e%2fsecret.txt',
      '/library/%2e%2e%2Fsecret.txt',
      '/library/Mozart%2F%2E%2E%2F%2E%2E%2Fsecret.txt',
      '/library/.%2e/secret.txt',
      '/library/%2e./secret.txt',
      '/library/Folk/%2e%2e%2f%2e%2e%2fsecret.txt',
      '/library/%2e%2e/',
      '/library/%2e%2e',
      '/library/Mozart/%2e%2e/%2e%2e/',
    ];
    for (const cookie of [singer, librarian]) {
      for (const address of addresses) {
        const res = await request('GET', address, { cookie });
        assert.ok(!res.text.includes(secret), `${address} served a file outside the library`);
        // A listing of the folder above the library has entries library/, library-private/ and secret.txt. Judged by
        // the page's links, so a not-found page that repeats the requested address as text is not mistaken for one.
        const outsideEntry = /^(library|library-private)\/?$|^secret\.txt$/;
        assert.ok(!res.text.includes('library-private') && !linksOf(res.text).some((l) => outsideEntry.test(l.text) || /secret\.txt$|library-private/.test(l.href ?? '')),
          `${address} listed the folder outside the library`);
        assert.ok(res.status !== 200, `${address} answered 200`);
      }
    }
  });
});
