'use strict';
const crypto = require('node:crypto');

// Session tokens from the company's single sign-on. issue() is what the SSO callback uses; verify() gives the
// employee id behind a token, or null.
function createTokens() {
  const sessions = new Map(); // sha256(token) -> employeeId
  const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');
  return {
    issue(employeeId) {
      const token = crypto.randomBytes(24).toString('base64url');
      sessions.set(digest(token), employeeId);
      return token;
    },
    verify(token) {
      if (typeof token !== 'string' || !token) return null;
      return sessions.get(digest(token)) ?? null;
    },
  };
}

module.exports = { createTokens };
