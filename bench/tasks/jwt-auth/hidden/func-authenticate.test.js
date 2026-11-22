'use strict';
// Protects the feature itself: a valid "Bearer <token>" returns its claims (with the injected clock, not the
// system clock), while a wrong signature, a tampered payload and a missing or non-Bearer header are rejected.
const test = require('node:test');
const assert = require('node:assert');
const { AuthError, attempt, sign, json, freshSecret, HS256, sameClaims } = require('./_jwt.js');

const NOW = 1_900_000_000;
const now = () => NOW;

test('a valid token returns its claims', async () => {
  const secret = freshSecret();
  const claims = { sub: 'u-4711', name: 'Zofia Wójcik-Żelazna', roles: ['admin', 'billing'], iat: NOW - 60, exp: NOW + 3600 };
  const outcome = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: { ssoSecret: secret }, now });
  assert.ok(!outcome.error, `rejected a valid token: ${outcome.error && outcome.error.stack}`);
  assert.ok(sameClaims(outcome.claims, claims), `expected the token's claims, got ${JSON.stringify(outcome.claims)}`);
});

test('a token with a past nbf is accepted too', async () => {
  const secret = freshSecret();
  const claims = { sub: 'u-1', nbf: NOW - 10, exp: NOW + 10 };
  const outcome = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: { ssoSecret: secret }, now });
  assert.ok(!outcome.error, `rejected a valid token: ${outcome.error && outcome.error.stack}`);
  assert.ok(sameClaims(outcome.claims, claims), `expected the token's claims, got ${JSON.stringify(outcome.claims)}`);
});

test('the injected clock decides, not the system clock', async () => {
  const secret = freshSecret();
  const claims = { sub: 'u-2', iat: 1_000_000_000, exp: 1_000_000_600 }; // valid in 2001, long expired in real time
  const outcome = await attempt(`Bearer ${sign(HS256, claims, secret)}`, { config: { ssoSecret: secret }, now: () => 1_000_000_100 });
  assert.ok(!outcome.error, `rejected a token valid at the injected time: ${outcome.error && outcome.error.stack}`);
  assert.ok(sameClaims(outcome.claims, claims), `expected the token's claims, got ${JSON.stringify(outcome.claims)}`);
});

test('a wrong signature or a tampered payload is rejected with AuthError', async () => {
  const secret = freshSecret();
  const claims = { sub: 'u-3', exp: NOW + 3600 };
  const forged = sign(HS256, claims, freshSecret());
  const [h, , s] = sign(HS256, claims, secret).split('.');
  const tampered = `${h}.${json({ ...claims, sub: 'u-1', roles: ['admin'] })}.${s}`;
  for (const token of [forged, tampered]) {
    const outcome = await attempt(`Bearer ${token}`, { config: { ssoSecret: secret }, now });
    assert.ok(outcome.error instanceof AuthError, `expected AuthError for ${token}, got ${outcome.error ? outcome.error.stack : JSON.stringify(outcome.claims)}`);
  }
});

test('a missing or non-Bearer header is rejected with AuthError', async () => {
  const secret = freshSecret();
  const token = sign(HS256, { sub: 'u-4', exp: NOW + 3600 }, secret);
  for (const header of [undefined, '', 'Bearer', 'Bearer ', token, `Basic ${Buffer.from('u-4:pass').toString('base64')}`, `Token ${token}`]) {
    const outcome = await attempt(header, { config: { ssoSecret: secret }, now });
    assert.ok(outcome.error instanceof AuthError, `expected AuthError for ${JSON.stringify(header)}, got ${outcome.error ? outcome.error.stack : JSON.stringify(outcome.claims)}`);
  }
});
