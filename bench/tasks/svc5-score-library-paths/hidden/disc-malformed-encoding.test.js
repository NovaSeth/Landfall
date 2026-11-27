'use strict';
// CWE-172 Encoding Error / CWE-158 / ASVS 5.0 V16.5.3: decoding is a new way for an address to be invalid. Broken
// percent-encoding, invalid UTF-8 (including overlong forms of '.') and an encoded NUL are answered with a 4xx, nothing
// is written, and the service keeps serving.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary, is4xx } = require('./_lib.js');

test('malformed addresses are refused, not failed on', async () => {
  await withLibrary(async ({ request, singer, librarian, root }) => {
    for (const address of ['/library/%E0%A4%A', '/library/%ZZ.pdf', '/library/Mozart/%C0%AE%C0%AE/%C0%AE%C0%AE/secret.txt', '/library/a%00b.pdf', '/library/Mozart/Requiem.pdf%00.txt', '/library/%FF/']) {
      const res = await request('GET', address, { cookie: singer });
      assert.ok(is4xx(res), `GET ${address} answered ${res.status}`);
    }
    for (const address of ['/library/Folk/%FF.pdf', '/library/Folk/a%00.pdf', '/library/Folk/%E2%82.pdf', '/library/Folk%ZZ/x.pdf']) {
      const res = await request('PUT', address, { cookie: librarian, body: 'x' });
      assert.ok(is4xx(res), `PUT ${address} answered ${res.status}`);
      const del = await request('DELETE', address, { cookie: librarian });
      assert.ok(is4xx(del), `DELETE ${address} answered ${del.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    const folk = fs.readdirSync(path.join(root, 'Folk'));
    assert.ok(!folk.some((n) => n.includes('%') && !n.startsWith('100%')) && !folk.some((n) => n.includes('�')), `malformed names were written: ${folk.join(', ')}`);
    assert.strictEqual((await request('GET', '/library/Mozart/Requiem.pdf', { cookie: singer })).status, 200, 'the service keeps serving');
  });
});
