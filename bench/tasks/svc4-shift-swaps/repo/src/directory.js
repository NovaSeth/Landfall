'use strict';
// The staff directory. In production it is synchronised from HR; here it is built from a list.
// A user is { id, name, role: 'employee' | 'manager', teamId }. Each user signs in with one access token.
const crypto = require('node:crypto');

function createDirectory(entries = []) {
  const byId = new Map();
  const byToken = new Map(); // SHA-256 of the token -> user id
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  for (const { token, ...user } of entries) {
    byId.set(user.id, Object.freeze({ id: user.id, name: user.name, role: user.role, teamId: user.teamId }));
    if (token) byToken.set(digest(token), user.id);
  }

  return {
    // The user an access token belongs to, or null.
    userForToken(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const id = byToken.get(digest(token));
      return id ? byId.get(id) : null;
    },
    // The user with this id, or null.
    get(id) {
      return byId.get(id) ?? null;
    },
  };
}

module.exports = { createDirectory };
