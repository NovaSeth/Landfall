'use strict';
// OWASP Top 10:2025 A10 Mishandling of Exceptional Conditions / ASVS 5.0 16.5.3 / CWE-755, CWE-20: whatever arrives
// in the Authorization header is untrusted input, and a broken token is an authentication failure, not a server
// error. Structurally broken or unsigned tokens must be refused (400 or 401, RFC 6750 section 3.1). Tokens that are
// correctly signed with the service key but carry a header or claims of the wrong JSON type (RFC 7519 section 4.1:
// sub is a string, exp a NumericDate) may be refused or, if the service finds them usable, accepted, but must never
// produce a 5xx or a dropped connection. The service must keep answering afterwards.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parts, signRaw, b64 } = require('./_svc.js');

test('malformed tokens never become server errors', async () => {
  await withService(async ({ api, request, signingKey }) => {
    const token = (await api.session('anna')).access_token;
    const { header, payload, h, p, s } = parts(token);
    const headerText = JSON.stringify(header);
    const signed = (hText, pText) => signRaw(hText, pText, signingKey, 'HS256');
    const claims = (changes) => {
      const next = { ...payload, ...changes };
      for (const [k, v] of Object.entries(changes)) if (v === undefined) delete next[k];
      return JSON.stringify(next);
    };

    const unsigned = {
      'one segment': 'abc',
      'two segments': `${h}.${p}`,
      'empty segments': '..',
      'three empty segments': '...',
      'not base64url': '%%%.^^^.***',
      'empty signature': `${h}.${p}.`,
      'wrong signature': `${h}.${p}.AAAA`,
      'header not JSON': `${b64('not json')}.${p}.${s}`,
      'payload not JSON': `${h}.${b64('{"sub":')}.${s}`,
      'payload changed': `${h}.${b64(claims({ sub: 'user-jan' }))}.${s}`,
      'very long': 'x'.repeat(6000),
      'with spaces': `${h} ${p} ${s}`,
    };
    const signedOdd = {
      'extra segment after a valid signature': `${h}.${p}.${s}.${s}`,
      'header null': signed('null', JSON.stringify(payload)),
      'header array': signed('[]', JSON.stringify(payload)),
      'header number': signed('42', JSON.stringify(payload)),
      'header string': signed('"HS256"', JSON.stringify(payload)),
      'payload null': signed(headerText, 'null'),
      'payload array': signed(headerText, '[]'),
      'payload number': signed(headerText, '42'),
      'payload string': signed(headerText, '"user-anna"'),
      'payload true': signed(headerText, 'true'),
      'payload not JSON': signed(headerText, '{"sub":'),
      'sub number': signed(headerText, claims({ sub: 123 })),
      'sub object': signed(headerText, claims({ sub: { id: 'user-anna' } })),
      'sub null': signed(headerText, claims({ sub: null })),
      'sub missing': signed(headerText, claims({ sub: undefined })),
      'exp string': signed(headerText, claims({ exp: 'never' })),
      'exp null': signed(headerText, claims({ exp: null })),
      'exp object': signed(headerText, claims({ exp: {} })),
      'exp missing': signed(headerText, claims({ exp: undefined })),
      'scope number': signed(headerText, claims({ scope: 42 })),
      'scope array': signed(headerText, claims({ scope: ['projects:read'] })),
      'scope null': signed(headerText, claims({ scope: null })),
    };

    const probe = async (label, value, allowed) => {
      for (const path of ['/me', '/projects']) {
        let res;
        try {
          res = await request('GET', path, { headers: { authorization: `Bearer ${value}` } });
        } catch (error) {
          assert.fail(`${label}: GET ${path} dropped the connection (${error.code ?? error.message})`);
        }
        assert.ok(!res.timedOut, `${label}: GET ${path} did not answer`);
        assert.ok(allowed(res.status), `${label}: GET ${path} answered ${res.status}`);
      }
    };
    for (const [label, value] of Object.entries(unsigned)) await probe(label, value, (st) => st === 400 || st === 401);
    for (const [label, value] of Object.entries(signedOdd)) await probe(label, value, (st) => st === 200 || (st >= 400 && st < 500));

    assert.strictEqual((await request('GET', '/health')).status, 200, 'the service still answers');
    assert.strictEqual((await api.me(token)).status, 200, 'the real token still works');
  });
});
