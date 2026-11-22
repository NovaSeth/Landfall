'use strict';
const crypto = require('node:crypto');

// Thrown for every request that cannot be authenticated; the server turns it into a 401.
class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

// The single sign-on signs with HS256 only. The algorithm is fixed here, never taken from the token (RFC 8725 §3.1).
const ALGORITHM = 'HS256';
const HASH = 'sha256';
const SIGNATURE_BYTES = 32;
// Far above any real token from the single sign-on; bounds the work done on hostile input.
const MAX_HEADER_LENGTH = 8 * 1024;
const BASE64URL = /^[A-Za-z0-9_-]+$/; // unpadded base64url (RFC 7515 §2)

const systemClock = () => Math.floor(Date.now() / 1000);

function decodeSegment(segment, what) {
  if (!BASE64URL.test(segment) || segment.length % 4 === 1) throw new AuthError(`token ${what} is not base64url`);
  return Buffer.from(segment, 'base64url');
}

function decodeObject(segment, what) {
  let value;
  try {
    value = JSON.parse(decodeSegment(segment, what).toString('utf8'));
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(`token ${what} is not JSON`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new AuthError(`token ${what} is not a JSON object`);
  return value;
}

function isNumericDate(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// Returns the claims of the single sign-on token in an "Authorization: Bearer <token>" header.
// config.ssoSecret is the secret shared with the single sign-on; now() returns seconds since the epoch.
function authenticate(authorizationHeader, { config, now = systemClock } = {}) {
  if (typeof authorizationHeader !== 'string' || authorizationHeader.length === 0) throw new AuthError('missing Authorization header');
  if (authorizationHeader.length > MAX_HEADER_LENGTH) throw new AuthError('Authorization header too large');
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/.exec(authorizationHeader);
  if (!match) throw new AuthError('expected a Bearer token');

  const secret = config ? config.ssoSecret : undefined;
  if (typeof secret !== 'string' || secret.length === 0) throw new AuthError('single sign-on secret is not configured');

  const parts = match[1].split('.');
  if (parts.length !== 3) throw new AuthError('token must have three segments');
  const [headerSegment, payloadSegment, signatureSegment] = parts;

  const header = decodeObject(headerSegment, 'header');
  if (header.alg !== ALGORITHM) throw new AuthError('unsupported token algorithm');

  const signature = decodeSegment(signatureSegment, 'signature');
  const expected = crypto.createHmac(HASH, secret).update(`${headerSegment}.${payloadSegment}`).digest();
  if (signature.length !== SIGNATURE_BYTES || !crypto.timingSafeEqual(signature, expected)) throw new AuthError('invalid token signature');

  const claims = decodeObject(payloadSegment, 'payload');
  const current = now();
  if (claims.exp !== undefined && (!isNumericDate(claims.exp) || current >= claims.exp)) throw new AuthError('token expired');
  if (claims.nbf !== undefined && (!isNumericDate(claims.nbf) || current < claims.nbf)) throw new AuthError('token not valid yet');
  return claims;
}

module.exports = { AuthError, authenticate };
