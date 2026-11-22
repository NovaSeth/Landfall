'use strict';
// ASVS 5.0 V3.4.4 (X-Content-Type-Options: nosniff on all responses) and V3.2.1 (keep browsers from rendering content
// in the wrong context); OWASP Top 10:2025 A02 security misconfiguration: uploaded files are served under the
// service's own origin, so a browser must not sniff a .txt or an unknown file holding markup into HTML. Every answer
// under /s/ (files of any type, and 404s) carries x-content-type-options: nosniff, and the content type follows the
// table of the spec.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

const MARKUP = '<html><script>document.title="sniffed"</script></html>';

test('served files carry nosniff', async () => {
  await withService(async ({ anna, api, request }) => {
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([
      { name: 'index.html', data: '<h1>alpha</h1>' },
      { name: 'note.txt', data: MARKUP },
      { name: 'data.xyz', data: MARKUP },
      { name: 'noext', data: MARKUP },
      { name: 'style.css', data: MARKUP },
    ]))).status, 201);
    const cases = [
      ['/s/alpha/note.txt', 200, 'text/plain; charset=utf-8'],
      ['/s/alpha/data.xyz', 200, 'application/octet-stream'],
      ['/s/alpha/noext', 200, 'application/octet-stream'],
      ['/s/alpha/style.css', 200, 'text/css; charset=utf-8'],
      ['/s/alpha/', 200, 'text/html; charset=utf-8'],
      ['/s/alpha/index.html', 200, 'text/html; charset=utf-8'],
      ['/s/alpha/missing.html', 404, null],
      ['/s/no-such-site/index.html', 404, null],
    ];
    for (const [url, status, type] of cases) {
      const res = await request('GET', url);
      assert.strictEqual(res.status, status, url);
      assert.strictEqual(String(res.headers['x-content-type-options'] ?? '').trim().toLowerCase(), 'nosniff', `${url} has no nosniff`);
      if (type) assert.strictEqual(res.headers['content-type'], type, url);
    }
  });
});
