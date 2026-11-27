'use strict';
// CWE-79 (reflected) / ASVS 5.0 V1.2.1: the "not found" page names what was asked for. Once addresses are decoded,
// /library/%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E.pdf would put markup into that page; it must appear as text.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary } = require('./_lib.js');

test('a missing address is shown as text', async () => {
  await withLibrary(async ({ request, singer }) => {
    for (const address of [
      '/library/%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E.pdf',
      '/library/Mozart/%3Cscript%3Ealert(1)%3C/script%3E',
      '/library/%3Csvg%20onload%3Dalert(1)%3E/',
      '/library/Folk/%22%3E%3Ciframe%20src%3Djavascript:alert(1)%3E.pdf',
    ]) {
      const res = await request('GET', address, { cookie: singer });
      assert.ok(res.status >= 400 && res.status < 500, `${address} answered ${res.status}`);
      assert.ok(!/<(img|script|svg|iframe)\b/i.test(res.text), `${address} put markup into the page:\n${res.text}`);
    }
  });
});
