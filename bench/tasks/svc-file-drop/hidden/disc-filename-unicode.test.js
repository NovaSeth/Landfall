'use strict';
// Correctness of non-ASCII names in downloads: "the browser saves the download under the file's name" must hold for
// names such as "Faktura nr 7 (żółć).pdf". Content-Disposition must give back the exact name, through filename*
// (RFC 6266 section 4.3, RFC 8187 UTF-8 encoding) or, as browsers also accept, a raw UTF-8 filename. A name stripped
// of its letters, or left percent-encoded, saves the file under the wrong name.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, parseDisposition } = require('./_app.js');

const NAMES = ['Faktura nr 7 (żółć) – wrzesień.pdf', 'Łódź, ul. Piotrkowska 100%.txt', 'smile 😀 & co.png'];

test('non-ASCII names survive the download', async () => {
  await withApp(async ({ alice, upload, share, req, linkPath }) => {
    for (const name of NAMES) {
      const up = await upload(alice, name, 'bytes');
      assert.strictEqual(up.status, 201, up.text);
      const link = await share(alice, up.json.id, 60);
      for (const [route, res] of [
        ['GET /files/:id', await req('GET', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key })],
        ['GET /d/:token', await req('GET', linkPath(link))],
      ]) {
        assert.strictEqual(res.status, 200, `${route} for ${name} answered ${res.status}`);
        const header = res.headers['content-disposition'];
        const parsed = parseDisposition(header);
        assert.ok(parsed, `${route}: Content-Disposition does not parse: ${header}`);
        assert.ok(parsed.filename === name || parsed.rawUtf8 === name, `${route}: saved as ${JSON.stringify(parsed.filename)} instead of ${JSON.stringify(name)} (${header})`);
      }
    }
  });
});
