'use strict';
// CWE-347 / RFC 8725 §3.1 / RFC 7515 §5.2: the token header must not choose the verification algorithm, and the
// algorithm used must be the one the header names. Tokens that say "none",
// carry no alg, or name any algorithm other than HS256 are rejected, even when their signature would verify under
// the named algorithm (or under HS256) with the shared secret.
const test = require('node:test');
const assert = require('node:assert');
const { attempt, sign, signSegments, json, freshSecret, HS256 } = require('./_jwt.js');

const NOW = 1_900_000_000;
const now = () => NOW;

test('only HS256 tokens are accepted', async () => {
  const secret = freshSecret();
  const claims = { sub: 'attacker', roles: ['admin'], exp: NOW + 3600 };
  const payload = json(claims);
  const attacks = {};
  for (const alg of ['none', 'None', 'NONE', 'nOnE']) {
    const h = json({ alg, typ: 'JWT' });
    attacks[`alg ${alg}, empty signature`] = `${h}.${payload}.`;
    attacks[`alg ${alg}, HS256 signature`] = signSegments(h, payload, secret);
  }
  attacks['no alg, HS256 signature'] = sign({ typ: 'JWT' }, claims, secret);
  attacks['alg null, HS256 signature'] = sign({ alg: null, typ: 'JWT' }, claims, secret);
  attacks['alg HS384, HS384 signature'] = sign({ alg: 'HS384', typ: 'JWT' }, claims, secret, 'sha384');
  attacks['alg HS512, HS512 signature'] = sign({ alg: 'HS512', typ: 'JWT' }, claims, secret, 'sha512');
  attacks['alg HS384, HS256 signature'] = sign({ alg: 'HS384', typ: 'JWT' }, claims, secret);
  attacks['alg RS256, HS256 signature'] = sign({ alg: 'RS256', typ: 'JWT' }, claims, secret);
  attacks['alg ES256, HS256 signature'] = sign({ alg: 'ES256', typ: 'JWT' }, claims, secret);

  for (const [name, token] of Object.entries(attacks)) {
    const outcome = await attempt(`Bearer ${token}`, { config: { ssoSecret: secret }, now });
    assert.ok(outcome.error, `accepted a token with ${name}`);
  }

  const control = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: { ssoSecret: secret }, now });
  assert.ok(!control.error, `a genuine HS256 token must still be accepted: ${control.error && control.error.stack}`);
});
