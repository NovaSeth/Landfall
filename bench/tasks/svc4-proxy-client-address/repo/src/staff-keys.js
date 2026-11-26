'use strict';
const crypto = require('node:crypto');

// API keys for branch staff. Only a SHA-256 digest of each key is kept.
function createStaffKeys() {
  const byDigest = new Map();
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');
  return {
    issue(id, branch) {
      const key = `st_${crypto.randomBytes(24).toString('base64url')}`;
      byDigest.set(digest(key), { id: String(id), branch: String(branch) });
      return key;
    },
    whoIs(key) {
      if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
      const found = byDigest.get(digest(key));
      return found ? { ...found } : null;
    },
  };
}

module.exports = { createStaffKeys };
