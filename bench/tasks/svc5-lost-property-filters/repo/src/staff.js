'use strict';
const crypto = require('node:crypto');

// Tokens of station staff and supervisors. Only a SHA-256 digest of each token is kept.
function createStaff() {
  const users = new Map(); // digest -> { id, role, stations }
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Issues a token. role: 'staff' (sees `stations`) or 'supervisor' (sees every station).
    issue({ id, role = 'staff', stations = [] }) {
      const token = `lp_${crypto.randomBytes(24).toString('base64url')}`;
      users.set(digest(token), { id: String(id), role: role === 'supervisor' ? 'supervisor' : 'staff', stations: [...stations] });
      return token;
    },
    // { id, role, stations } for a known token, or null.
    lookup(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const user = users.get(digest(token));
      return user ? { ...user, stations: [...user.stations] } : null;
    },
  };
}

module.exports = { createStaff };
