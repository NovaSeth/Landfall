'use strict';
const crypto = require('node:crypto');

const ROLES = ['packer', 'support', 'manager', 'owner'];

// Staff sessions. Every staff member works for one shop and has one role.
function createStaff() {
  const sessions = new Map(); // sha256(token) -> { userId, shopId, role }
  const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');
  return {
    // Signs a staff member in and returns their session token.
    signIn({ userId, shopId, role }) {
      if (!ROLES.includes(role)) throw new Error(`unknown role ${role}`);
      const token = `sd_${crypto.randomBytes(24).toString('base64url')}`;
      sessions.set(digest(token), { userId, shopId, role });
      return token;
    },
    // { userId, shopId, role } for a session token, or null.
    lookup(token) {
      if (typeof token !== 'string' || !token || token.length > 200) return null;
      const s = sessions.get(digest(token));
      return s ? { ...s } : null;
    },
  };
}

module.exports = { createStaff, ROLES };
