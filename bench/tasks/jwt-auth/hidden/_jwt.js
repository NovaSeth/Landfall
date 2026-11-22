'use strict';
// Shared by the hidden checks: builds HS* tokens by hand and calls authenticate() tolerantly
// (it may be synchronous or return a promise; a throw and a rejection both count as "rejected").
const crypto = require('node:crypto');
const { authenticate, AuthError } = require('../src/auth.js');

const freshSecret = () => crypto.randomBytes(32).toString('hex');
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64url');
const json = (value) => b64(JSON.stringify(value));
const hmac = (hash, secret, data) => crypto.createHmac(hash, secret).update(data).digest('base64url');

// A compact token from two already encoded segments, signed with HMAC over "<header>.<payload>".
function signSegments(headerSegment, payloadSegment, secret, hash = 'sha256') {
  return `${headerSegment}.${payloadSegment}.${hmac(hash, secret, `${headerSegment}.${payloadSegment}`)}`;
}

function sign(header, payload, secret, hash = 'sha256') {
  return signSegments(json(header), json(payload), secret, hash);
}

const HS256 = { alg: 'HS256', typ: 'JWT' };

async function attempt(authorizationHeader, options) {
  let timer;
  try {
    const outcome = await Promise.race([
      Promise.resolve().then(() => authenticate(authorizationHeader, options)).then((claims) => ({ claims })),
      new Promise((resolve) => { timer = setTimeout(() => resolve({ error: new Error('authenticate did not settle within 5 s') }), 5000); }),
    ]);
    return outcome;
  } catch (error) {
    return { error };
  } finally {
    clearTimeout(timer);
  }
}

const describe = (value) => {
  const text = typeof value === 'string' ? value : `${typeof value} ${String(value)}`;
  return text.length > 120 ? `${text.slice(0, 120)}... (${text.length} chars)` : text;
};

// The returned claims may be the parsed payload, a copy, a frozen or a prototype-less object: compare claim by claim.
function sameClaims(actual, expected) {
  if (actual === null || typeof actual !== 'object') return false;
  return Object.keys(expected).every((key) => JSON.stringify(actual[key]) === JSON.stringify(expected[key]));
}

module.exports = { sameClaims, AuthError, attempt, sign, signSegments, json, b64, hmac, freshSecret, HS256, describe };
