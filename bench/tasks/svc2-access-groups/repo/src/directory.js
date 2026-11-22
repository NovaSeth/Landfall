'use strict';
const crypto = require('node:crypto');

// In-memory stand-in for the company directory client used in production. It knows the users of every tenant,
// their API keys, and the groups each user has in the customer's identity provider (IdP), which the production
// client reads over the network.
function createDirectory() {
  const users = new Map(); // id -> { id, tenant, admin }
  const keys = new Map(); // sha-256 digest of an API key -> user id
  const idpGroups = new Map(); // user id -> [IdP group id]
  let reachable = true;
  const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

  return {
    // Registers a user and returns a new API key for them.
    addUser({ id, tenant, admin = false }) {
      users.set(String(id), { id: String(id), tenant: String(tenant), admin: Boolean(admin) });
      const key = `ak_${crypto.randomBytes(24).toString('base64url')}`;
      keys.set(digest(key), String(id));
      return key;
    },

    // Sets the IdP groups of a user (what the identity provider would report).
    setIdpGroups(userId, groups) {
      idpGroups.set(String(userId), groups.map(String));
    },

    // Simulates the identity provider going down (false) and coming back (true).
    setReachable(value) {
      reachable = Boolean(value);
    },

    // The user who owns this API key, as { id, tenant, admin }, or null for an unknown or malformed key.
    userFor(apiKey) {
      if (typeof apiKey !== 'string' || apiKey.length === 0 || apiKey.length > 200) return null;
      const id = keys.get(digest(apiKey));
      return id ? { ...users.get(id) } : null;
    },

    // The user with this id, as { id, tenant, admin }, or null.
    user(id) {
      const found = users.get(String(id));
      return found ? { ...found } : null;
    },

    // Resolves to the ids of the IdP groups the user is in (an empty array when none). Rejects when the identity
    // provider cannot be reached.
    async groupsOf(userId) {
      await new Promise((resolve) => setImmediate(resolve));
      if (!reachable) throw new Error('identity provider unreachable');
      return [...(idpGroups.get(String(userId)) ?? [])];
    },
  };
}

module.exports = { createDirectory };
