'use strict';

// Maps API keys to tenants. createTenants([{ id, name, apiKey }]) returns { authenticate(apiKey) }, which answers
// the tenant { id, name } that owns the key, or null.
function createTenants(list) {
  const byKey = new Map(list.map(({ id, name, apiKey }) => [apiKey, Object.freeze({ id, name })]));
  return {
    authenticate(apiKey) {
      if (typeof apiKey !== 'string' || apiKey.length === 0) return null;
      return byKey.get(apiKey) ?? null;
    },
  };
}

module.exports = { createTenants };
