'use strict';
// ASVS 5.0 V11.2.3 (at least 128 bits of security) and V16.5.3 (fail securely, no fail-open) / RFC 2104 section 3
// (HMAC keys shorter than the hash output are strongly discouraged) / CWE-326 / CWE-1391: anyone who knows or guesses
// the signing key can open every gallery. A service configured with an empty, missing or 8-byte linkSecret must not
// hand out links: it may refuse to start (createServer or listen throws) or refuse to make links (no 201), but it
// must not sign with that key.
const test = require('node:test');
const assert = require('node:assert');
const { startService } = require('./_svc.js');

for (const [label, secret] of [['empty', ''], ['8 bytes', 'changeme'], ['missing', null]]) {
  test(`a ${label} link secret makes no links`, async () => {
    let service;
    try {
      service = await startService({ secret: secret ?? undefined });
    } catch {
      return; // refused to start: fine
    }
    try {
      const { req, ola } = service;
      await req('POST', '/galleries', { key: ola.key, body: { slug: 'kowalski-family', title: 'Kowalski family' } });
      const link = await req('POST', '/galleries/kowalski-family/links', { key: ola.key, body: { days: 7 } });
      assert.notStrictEqual(link.status, 201, `a link was signed with a ${label} key: ${link.json?.url}`);
      assert.ok(!(link.json && typeof link.json.url === 'string'), 'a link was handed out');
    } finally {
      await service.close();
    }
  });
}
