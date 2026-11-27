'use strict';
const crypto = require('node:crypto');

// Bearer tokens for teachers, pupils and guardians. Only a SHA-256 digest of each token is kept.
// A principal is { kind: 'teacher', teacherId }, { kind: 'pupil', pupilId } or { kind: 'guardian', guardianId }.
function createAuth() {
  const principals = new Map(); // digest -> principal
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Issues a new token for a principal and returns it.
    issue(principal) {
      const token = `gb_${crypto.randomBytes(24).toString('base64url')}`;
      principals.set(digest(token), { ...principal });
      return token;
    },

    // The principal a token belongs to (a copy), or null for an unknown or malformed token.
    identify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const principal = principals.get(digest(token));
      return principal ? { ...principal } : null;
    },
  };
}

module.exports = { createAuth };
