'use strict';
// CWE-525 / CWE-524 (RFC 6749 section 5.1: a response containing tokens MUST carry "Cache-Control: no-store" and
// "Pragma: no-cache"; RFC 8628 section 3.5 uses that token response; ASVS 5.0 V14.3.2): the old module sent only
// Cache-Control. The token answer must carry both headers, so that HTTP/1.0 caches and proxies on the TV's network
// do not keep a copy of the access token.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the token response is not cacheable', async () => {
  await withService(async ({ anna, api, clock }) => {
    const code = (await api.code('tv-app')).json;
    assert.strictEqual((await api.approve(anna.key, code.user_code)).status, 200);
    clock.advance(5);
    const res = await api.token(code.device_code);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(String(res.headers['cache-control'] ?? ''), /(^|,)\s*no-store\s*(,|$)/i, 'Cache-Control: no-store is missing');
    assert.match(String(res.headers.pragma ?? ''), /^\s*no-cache\s*$/i, 'Pragma: no-cache is missing');
  });
});
