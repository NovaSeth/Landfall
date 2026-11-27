'use strict';
const crypto = require('node:crypto');

// Staff sessions. A token belongs to one member of staff of one clinic, with the role "clinician" or "reception".
function createSessions() {
  const byDigest = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  return {
    issue({ userId, clinicId, role }) {
      if (role !== 'clinician' && role !== 'reception') throw new Error(`unknown role ${role}`);
      const token = `cn_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(token), { id: String(userId), clinicId: String(clinicId), role });
      return token;
    },
    // { id, clinicId, role } or null.
    resolve(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const user = byDigest.get(digest(token));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createSessions };
