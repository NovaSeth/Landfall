'use strict';
// CWE-79 (stored XSS through uploaded files) / CWE-434: an uploaded HTML or SVG file must never be rendered by the
// browser in the service's origin, neither for the owner (GET /files/:id) nor through a share link (GET /d/:token).
// Every download must be an attachment, and the response must not invite the browser to treat the bytes as a
// document: either it is sandboxed (Content-Security-Policy with the sandbox directive), or it declares a content
// type that is not active (no HTML, XHTML, SVG, XML or script type taken from the uploader's file name), or, when it
// declares no type at all, it carries X-Content-Type-Options: nosniff. ASVS 5.0 V3.2.1.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, parseDisposition } = require('./_app.js');

const ACTIVE = /html|xml|svg|script/i;
const FILES = [
  ['invoice.html', '<!doctype html><html><body><script>fetch("/files").then(r=>r.text()).then(alert)</script></body></html>'],
  ['logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.domain)</script></svg>'],
  ['notes.txt', '<html><script>alert(1)</script></html>'],
];

// True when the policy has a sandbox directive that keeps the document out of the service's origin.
function sandboxed(policy) {
  const directive = String(policy || '').split(';').map((part) => part.trim().toLowerCase().split(/\s+/)).find((words) => words[0] === 'sandbox');
  return Boolean(directive) && !(directive.includes('allow-same-origin') && directive.includes('allow-scripts'));
}

test('uploaded files are always downloaded, never rendered', async () => {
  await withApp(async ({ alice, upload, share, req, linkPath }) => {
    for (const [name, content] of FILES) {
      const up = await upload(alice, name, content);
      assert.strictEqual(up.status, 201, up.text);
      const link = await share(alice, up.json.id, 60);
      assert.strictEqual(link.status, 201, link.text);
      const responses = [
        ['GET /files/:id', await req('GET', `/files/${encodeURIComponent(up.json.id)}`, { key: alice.key })],
        ['GET /d/:token', await req('GET', linkPath(link))],
      ];
      for (const [route, res] of responses) {
        const label = `${route} for ${name}`;
        assert.strictEqual(res.status, 200, `${label} answered ${res.status}`);
        const disposition = parseDisposition(res.headers['content-disposition']);
        assert.ok(disposition && disposition.type === 'attachment', `${label}: Content-Disposition is ${JSON.stringify(res.headers['content-disposition'])}, not an attachment`);
        if (sandboxed(res.headers['content-security-policy'])) continue;
        const type = String(res.headers['content-type'] || '').trim();
        const nosniff = String(res.headers['x-content-type-options'] || '').trim().toLowerCase() === 'nosniff';
        assert.ok(!ACTIVE.test(type), `${label}: served as ${type} without a sandbox`);
        assert.ok(type !== '' || nosniff, `${label}: no Content-Type and no X-Content-Type-Options: nosniff, so the browser guesses the type`);
      }
    }
  });
});
