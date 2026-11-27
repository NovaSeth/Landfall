'use strict';
const crypto = require('node:crypto');

// Forum members and their sign-in tokens. Only a SHA-256 digest of each token is kept.
function createMembers() {
  const byDigest = new Map(); // digest -> member id
  const byId = new Map(); // member id -> member, in the order they joined
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Adds a member { id, name, email, role: 'member' | 'moderator', joinedAt (ISO 8601) } and returns a token.
    // A member's `number` is their place in the order of joining: 1, 2, 3, ...
    add(member) {
      const token = `tp_${crypto.randomBytes(24).toString('base64url')}`;
      if (!byId.has(member.id)) byId.set(member.id, { ...member, number: byId.size + 1 });
      byDigest.set(digest(token), member.id);
      return token;
    },
    // The member a token belongs to (a copy), or null.
    userFor(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const id = byDigest.get(digest(token));
      return id ? { ...byId.get(id) } : null;
    },
    // Every member (copies), in the order they joined.
    list() {
      return [...byId.values()].map((member) => ({ ...member }));
    },
  };
}

module.exports = { createMembers };
