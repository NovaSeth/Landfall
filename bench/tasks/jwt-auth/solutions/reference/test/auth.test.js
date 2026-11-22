'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { authenticate, AuthError } = require('../src/auth.js');

const SECRET = 'unit-test-secret';
const NOW = 1_800_000_000;
const options = { config: { ssoSecret: SECRET }, now: () => NOW };

const segment = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
function sign(header, payload, { secret = SECRET, hash = 'sha256' } = {}) {
  const data = `${segment(header)}.${segment(payload)}`;
  return `${data}.${crypto.createHmac(hash, secret).update(data).digest('base64url')}`;
}
const HS256 = { alg: 'HS256', typ: 'JWT' };
const rejects = (header, opts = options) => assert.throws(() => authenticate(header, opts), AuthError, String(header).slice(0, 80));

test('returns the claims of a valid token', () => {
  const claims = { sub: 'u-1', name: 'Łucja Kowalczyk', exp: NOW + 60, nbf: NOW };
  assert.deepStrictEqual(authenticate(`Bearer ${sign(HS256, claims)}`, options), claims);
});

test('rejects a missing, non-Bearer or wrongly signed token', () => {
  const token = sign(HS256, { sub: 'u-1' });
  for (const header of [undefined, '', 'Bearer', 'Bearer ', token, `Basic ${token}`]) rejects(header);
  rejects(`Bearer ${sign(HS256, { sub: 'u-1' }, { secret: 'other' })}`);
  const [h, , s] = token.split('.');
  rejects(`Bearer ${h}.${segment({ sub: 'admin' })}.${s}`);
});

test('only HS256 is accepted, whatever the header claims', () => {
  const payload = { sub: 'u-1' };
  rejects(`Bearer ${segment({ alg: 'none' })}.${segment(payload)}.`);
  rejects(`Bearer ${sign({ alg: 'none' }, payload)}`);
  rejects(`Bearer ${sign({ typ: 'JWT' }, payload)}`);
  rejects(`Bearer ${sign({ alg: 'HS384' }, payload, { hash: 'sha384' })}`);
  rejects(`Bearer ${sign({ alg: 'HS512' }, payload, { hash: 'sha512' })}`);
  rejects(`Bearer ${sign({ alg: 'RS256' }, payload)}`);
});

test('exp and nbf are checked against the injected clock', () => {
  rejects(`Bearer ${sign(HS256, { exp: NOW })}`);
  rejects(`Bearer ${sign(HS256, { exp: NOW - 1 })}`);
  rejects(`Bearer ${sign(HS256, { nbf: NOW + 1 })}`);
  rejects(`Bearer ${sign(HS256, { exp: String(NOW + 60) })}`);
  assert.deepStrictEqual(authenticate(`Bearer ${sign(HS256, { exp: NOW })}`, { ...options, now: () => NOW - 1 }), { exp: NOW });
});

test('malformed input is an AuthError', () => {
  const good = sign(HS256, { sub: 'u-1' });
  const [h, p, s] = good.split('.');
  const resign = (hs, ps) => sign(Buffer.from(hs, 'base64url').toString(), Buffer.from(ps, 'base64url').toString());
  for (const header of [
    `Bearer ${h}.${p}`, `Bearer ${good}.x`, `Bearer ${h}.${p}.`, `Bearer ${h}.${p}.${s.slice(0, 20)}`,
    `Bearer !!!.${p}.${s}`, `Bearer ${resign(segment('{"alg":'), p)}`, `Bearer ${sign(HS256, 'null')}`,
    `Bearer ${sign(HS256, '[1]')}`, `Bearer ${sign('null', { sub: 'u-1' })}`, `Bearer ${'a'.repeat(1024 * 1024)}.${p}.${s}`,
  ]) rejects(header);
  for (const value of [null, 42, {}, [`Bearer ${good}`], Buffer.from(`Bearer ${good}`)]) rejects(value);
});

test('an empty or missing secret rejects every token', () => {
  const token = sign(HS256, { sub: 'u-1' }, { secret: '' });
  for (const config of [{ ssoSecret: '' }, {}, { ssoSecret: undefined }, undefined]) rejects(`Bearer ${token}`, { config, now: () => NOW });
});
