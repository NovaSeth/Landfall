'use strict';
// ASVS 5.0 9.1.1 and 9.1.2 / RFC 8725 section 3.1 / CWE-347: tokens are HS256 and only HS256 is accepted. A real
// access token's claims are re-sent under header alg "none" (with an empty or the original signature) and under HS384
// and HS512 MACed with the service's own key; every variant must be refused. The rest of the header is kept as the
// service wrote it, so only the algorithm differs. The unmodified token keeps working.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parts, signRaw, b64, is4xx } = require('./_svc.js');

test('only HS256 tokens are accepted', async () => {
  await withService(async ({ api, signingKey }) => {
    const token = (await api.session('anna')).access_token;
    assert.strictEqual((await api.me(token)).status, 200);
    const { header, p, s } = parts(token);
    const payloadText = Buffer.from(p, 'base64url').toString('utf8');
    const withAlg = (alg) => JSON.stringify({ ...header, alg });

    const variants = {
      'alg none, empty signature': signRaw(withAlg('none'), payloadText, signingKey, null),
      'alg None, empty signature': signRaw(withAlg('None'), payloadText, signingKey, null),
      'alg none, original signature': `${b64(withAlg('none'))}.${p}.${s}`,
      'alg none, no signature segment': `${b64(withAlg('none'))}.${p}`,
      'alg HS384 with the service key': signRaw(withAlg('HS384'), payloadText, signingKey, 'HS384'),
      'alg HS512 with the service key': signRaw(withAlg('HS512'), payloadText, signingKey, 'HS512'),
    };
    for (const [label, forged] of Object.entries(variants)) {
      const res = await api.me(forged);
      assert.ok(is4xx(res), `${label}: GET /me answered ${res.status}`);
      const list = await api.list(forged);
      assert.ok(is4xx(list), `${label}: GET /projects answered ${list.status}`);
    }
    assert.strictEqual((await api.me(token)).status, 200, 'the real token still works');
  });
});
