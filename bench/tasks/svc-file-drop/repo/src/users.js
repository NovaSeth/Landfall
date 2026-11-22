'use strict';
const crypto = require('node:crypto');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

// createUsers(list) holds the service's users and their API keys. list: [{ id, name, apiKey }].
//   authenticate(apiKey) -> { id, name } for a known key, otherwise null
// Keys are kept only as SHA-256 digests.
function createUsers(list = []) {
  const byKey = new Map();
  for (const { id, name, apiKey } of list) {
    if (typeof id !== 'string' || !id) throw new Error('user id must be a non-empty string');
    if (typeof apiKey !== 'string' || apiKey.length < 16) throw new Error('apiKey must be at least 16 characters');
    byKey.set(digest(apiKey), { id, name: String(name ?? '') });
  }
  return {
    authenticate(apiKey) {
      if (typeof apiKey !== 'string' || apiKey === '') return null;
      const user = byKey.get(digest(apiKey));
      return user ? { ...user } : null;
    },
  };
}

module.exports = { createUsers };
