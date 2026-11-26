'use strict';
// CWE-113 / CWE-116, ASVS 5.0 V5.4.2 (file names in response headers encoded per RFC 6266 to preserve the header's
// structure) and V5.4.1. Names come from users' browsers and may hold quotes, semicolons, backslashes and any
// Unicode. The old code pasted the name into filename="..."; a quote ends the value early and lets the name add
// parameters (a different filename*, which browsers prefer), and characters outside Latin-1 cannot go into a header
// at all. Every name must come out as a well-formed header from which the browser saves exactly the original name
// (RFC 8187 filename* or a correctly escaped quoted string), with the documented disposition type.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS, parseDisposition, savedName } = require('./_svc.js');

const NAMES = [
  ['quote"d name.pdf', 'application/pdf', 'attachment'],
  ['semi;colon=1.txt', 'text/plain', 'attachment'],
  ['back\\slash.txt', 'text/plain', 'attachment'],
  ["it's (final) 100%.txt", 'text/plain', 'attachment'],
  ['%22encoded%22.txt', 'text/plain', 'attachment'],
  ['zażółć gęślą jaźń.pdf', 'application/pdf', 'attachment'],
  ['請求書 2026.txt', 'text/plain', 'attachment'],
  ['zrzut ekranu 😀.png', 'image/png', 'inline'],
  ['invoice.pdf"; filename*=UTF-8\'\'evil.html', 'application/pdf', 'attachment'],
  ['a.png"; inline; x="', 'image/png', 'inline'],
];

test('every file name survives the Content-Disposition header', async () => {
  await withService(async ({ api }) => {
    for (const [name, type, disposition] of NAMES) {
      const up = await api.upload(KEYS.cara, 'T-1', name, `content of ${name}`, { type });
      assert.strictEqual(up.status, 201, `${JSON.stringify(name)}: ${up.status} ${up.text}`);
      assert.strictEqual(up.json.name, name);
      const res = await api.download(KEYS.cara, up.json.id);
      assert.strictEqual(res.status, 200, `${JSON.stringify(name)}: download answered ${res.status} ${res.text.slice(0, 100)}`);
      assert.strictEqual(res.text, `content of ${name}`);
      let parsed;
      assert.doesNotThrow(() => { parsed = parseDisposition(res.headers['content-disposition']); }, `${JSON.stringify(name)}: malformed header ${res.headers['content-disposition']}`);
      assert.strictEqual(parsed.type, disposition, `${JSON.stringify(name)}: ${res.headers['content-disposition']}`);
      assert.strictEqual(savedName(parsed), name, `${JSON.stringify(name)}: the browser would save ${JSON.stringify(savedName(parsed))} (${res.headers['content-disposition']})`);
    }
  });
});
