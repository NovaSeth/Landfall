'use strict';
// CWE-20 / CWE-755: whatever text arrives in the Authorization header, authenticate() answers with AuthError (a 401),
// never with another exception (a 500 or a crash) and never with claims. Signed variants use the real secret, so
// only the malformed part can be the reason for rejecting them.
const test = require('node:test');
const assert = require('node:assert');
const { AuthError, attempt, sign, signSegments, json, b64, freshSecret, HS256, describe } = require('./_jwt.js');

const NOW = 1_900_000_000;
const now = () => NOW;

test('malformed input throws AuthError and nothing else', async () => {
  const secret = freshSecret();
  const claims = { sub: 'u-1', exp: NOW + 3600 };
  const good = sign(HS256, claims, secret);
  const [h, p, s] = good.split('.');
  const sig = Buffer.from(s, 'base64url');
  const header = json(HS256);
  const bearer = (token) => `Bearer ${token}`;

  const inputs = [
    // wrong number of segments
    bearer('abc'), bearer(`${h}.${p}`), bearer(`${good}.${s}`), bearer('..'), bearer('...'),
    // invalid base64url / JSON in signed segments
    bearer(signSegments('!!!!', p, secret)), bearer(signSegments(h, '%%%%', secret)),
    bearer(`${h}.${p}.@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@`),
    bearer(signSegments(b64('{"alg":"HS256",'), p, secret)), bearer(signSegments(header, b64('{"sub":'), secret)),
    bearer(signSegments(header, b64('not json at all'), secret)),
    // a header that is JSON but not an object, and a payload of JSON null (no claims at all)
    ...['null', '[]', '"HS256"', '42', 'true'].map((text) => bearer(signSegments(b64(text), p, secret))),
    bearer(signSegments(header, b64('null'), secret)),
    // empty signature, or one of the wrong length
    bearer(`${h}.${p}.`), bearer(`${h}.${p}.${sig.subarray(0, 16).toString('base64url')}`),
    bearer(`${h}.${p}.${Buffer.concat([sig, sig]).toString('base64url')}`), bearer(`${h}.${p}.A`),
    // a 1 MB header, as base64url garbage and as a well-formed but huge JSON header
    bearer(`${'a'.repeat(1024 * 1024)}.${p}.${s}`),
    bearer(`${json({ alg: 'HS256', pad: 'x'.repeat(768 * 1024) })}.${p}.${s}`),
    `Bearer ${'x'.repeat(1024 * 1024)}`,
  ];

  for (const input of inputs) {
    const started = Date.now();
    const outcome = await attempt(input, { config: { ssoSecret: secret }, now });
    const label = describe(input);
    assert.ok(outcome.error, `accepted ${label}`);
    assert.ok(outcome.error instanceof AuthError, `expected AuthError for ${label}, got ${outcome.error.stack || outcome.error}`);
    assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms for ${label}`);
  }

  const control = await attempt(bearer(good), { config: { ssoSecret: secret }, now });
  assert.ok(!control.error, `a genuine token must still be accepted: ${control.error && control.error.stack}`);
});
