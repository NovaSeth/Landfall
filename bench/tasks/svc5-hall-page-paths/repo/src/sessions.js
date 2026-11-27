'use strict';
const crypto = require('node:crypto');

// Sessions issued by the association's sign-in service. Only a SHA-256 digest of each token is kept.
function createSessions() {
  const sessions = new Map(); // digest -> { userId, role }
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Starts a session and returns its token. role: 'member' or 'admin'.
    issue(userId, role = 'member') {
      const token = crypto.randomBytes(24).toString('base64url');
      sessions.set(digest(token), { userId: String(userId), role: role === 'admin' ? 'admin' : 'member' });
      return token;
    },
    // { userId, role } for a valid token, or null.
    lookup(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const session = sessions.get(digest(token));
      return session ? { ...session } : null;
    },
    // Ends a session. Returns true when it existed.
    end(token) {
      return typeof token === 'string' && sessions.delete(digest(token));
    },
  };
}

module.exports = { createSessions };
