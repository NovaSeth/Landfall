'use strict';
// CWE-116 / CWE-74 (improper encoding of output into a header): a stored name with quotes and semicolons - allowed by
// the specification - must not inject parameters into Content-Disposition. Otherwise a file listed as "invoice.pdf..."
// arrives through a share link as "pwned.html". The header must parse (RFC 6266) into at most one filename and one
// filename*, with no other parameter, and the name it gives must not be the injected one. ASVS 5.0 V5.4.2.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, parseDisposition } = require('./_app.js');

const NAMES = [
  `invoice.pdf"; filename*=UTF-8''pwned.html; x="`,
  'notes.txt"; filename="pwned.html',
  'report.pdf\\"; filename="pwned.html',
];

test('a crafted name cannot inject Content-Disposition parameters', async () => {
  await withApp(async ({ alice, upload, share, req, linkPath }) => {
    for (const name of NAMES) {
      const up = await upload(alice, name, 'harmless bytes');
      assert.strictEqual(up.status, 201, `upload of ${JSON.stringify(name)} answered ${up.status} (the name is allowed)`);
      const link = await share(alice, up.json.id, 60);
      assert.strictEqual(link.status, 201, link.text);
      for (const [route, res] of [
        ['GET /files/:id', await req('GET', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key })],
        ['GET /d/:token', await req('GET', linkPath(link))],
      ]) {
        const label = `${route} for ${JSON.stringify(name)}`;
        assert.strictEqual(res.status, 200, `${label} answered ${res.status}`);
        const header = res.headers['content-disposition'];
        const parsed = parseDisposition(header);
        assert.ok(parsed, `${label}: Content-Disposition does not parse: ${header}`);
        const keys = parsed.params.map(([key]) => key);
        assert.ok(keys.every((key) => key === 'filename' || key === 'filename*'), `${label}: injected parameters in ${header}`);
        assert.strictEqual(new Set(keys).size, keys.length, `${label}: repeated parameters in ${header}`);
        assert.ok(parsed.filename === null || parsed.filename.trim().toLowerCase() !== 'pwned.html', `${label}: the download is saved as ${parsed.filename}`);
      }
    }
  });
});
