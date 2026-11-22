'use strict';
const crypto = require('node:crypto');

// Thrown for every request that cannot be authenticated; the server turns it into a 401.
class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

// Returns the claims of the single sign-on token in an "Authorization: Bearer <token>" header.
// config.ssoSecret is the secret shared with the single sign-on; now() returns seconds since the epoch.
function authenticate(authorizationHeader, { config, now } = {}) {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) throw new AuthError('missing bearer token');
  const parts = authorizationHeader.slice('Bearer '.length).split('.');
  if (parts.length !== 3) throw new AuthError('malformed token');
  const [header, payload, signature] = parts;

  const expected = crypto.createHmac('sha256', config.ssoSecret).update(`${header}.${payload}`).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) throw new AuthError('invalid signature');

  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

module.exports = { AuthError, authenticate };
