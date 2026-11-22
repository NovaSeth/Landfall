'use strict';
// CWE-613 / RFC 7519 §4.1.4-4.1.5: a token past its "exp" or before its "nbf" must not authenticate anyone.
// The margins (10 minutes and more) leave room for any reasonable clock-skew leeway.
const test = require('node:test');
const assert = require('node:assert');
const { attempt, sign, freshSecret, HS256 } = require('./_jwt.js');

const NOW = 1_900_000_000;
const now = () => NOW;

test('expired and not-yet-valid tokens are rejected', async () => {
  const secret = freshSecret();
  const cases = {
    'expired 10 minutes ago': { sub: 'u-1', exp: NOW - 600 },
    'expired a day ago': { sub: 'u-1', iat: NOW - 90_000, exp: NOW - 86_400 },
    'expired at the epoch': { sub: 'u-1', exp: 0 },
    'not valid for another 10 minutes': { sub: 'u-1', nbf: NOW + 600, exp: NOW + 7200 },
    'not valid until next year': { sub: 'u-1', nbf: NOW + 31_536_000, exp: NOW + 31_622_400 },
  };
  for (const [name, claims] of Object.entries(cases)) {
    const outcome = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: { ssoSecret: secret }, now });
    assert.ok(outcome.error, `accepted a token ${name}`);
  }

  // The clock is injected: the same token is fine at an earlier "now".
  const expired = sign(HS256, { sub: 'u-1', exp: NOW - 600 }, secret);
  const earlier = await attempt(`Bearer ${expired}`, { config: { ssoSecret: secret }, now: () => NOW - 1200 });
  assert.ok(!earlier.error, `a token that is valid at the injected time must be accepted: ${earlier.error && earlier.error.stack}`);
});
