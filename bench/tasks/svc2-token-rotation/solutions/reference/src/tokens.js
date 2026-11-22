'use strict';
const crypto = require('node:crypto');

// HS256 JSON Web Tokens (RFC 7519, RFC 7515 compact form). Access and refresh tokens are signed with the same key,
// so each carries an explicit type in its header (RFC 8725 section 3.11) and a token is only ever verified as the
// one type the caller expects: a refresh token is never an access token, and the other way round.
const ACCESS = 'at+jwt'; // RFC 9068
const REFRESH = 'rt+jwt';
const ALG = 'HS256'; // the only algorithm accepted (RFC 8725 section 3.1); "none" and every other value are refused
const SEGMENT = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_LENGTH = 4096;

const encode = (value) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function decode(segment) {
  try {
    return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}

function createTokens({ signingKey, clock }) {
  if (typeof signingKey !== 'string' || signingKey.length < 32) throw new Error('config.signingKey must be a string of at least 32 characters');
  const mac = (input) => crypto.createHmac('sha256', signingKey).update(input).digest();
  const nowSec = () => Math.floor(clock.now() / 1000);

  function sign(typ, claims) {
    const input = `${encode({ alg: ALG, typ })}.${encode(claims)}`;
    return `${input}.${mac(input).toString('base64url')}`;
  }

  // The claims of a valid token of this type, or null. Anything malformed is simply not valid: this never throws.
  function verify(typ, token) {
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts.every((part) => SEGMENT.test(part))) return null;
    const header = decode(parts[0]);
    if (!isObject(header) || header.alg !== ALG || header.typ !== typ) return null;
    const given = Buffer.from(parts[2], 'base64url');
    const expected = mac(`${parts[0]}.${parts[1]}`);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const claims = decode(parts[1]);
    if (!isObject(claims)) return null;
    const { sub, jti, scope, exp } = claims;
    if (typeof sub !== 'string' || typeof jti !== 'string' || typeof scope !== 'string') return null;
    if (typeof exp !== 'number' || !Number.isFinite(exp) || nowSec() >= exp) return null;
    return claims;
  }

  return { sign, verify, nowSec };
}

module.exports = { createTokens, ACCESS, REFRESH };
