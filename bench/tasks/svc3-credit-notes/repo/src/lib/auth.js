'use strict';
const { ApiError, forbidden, notFound } = require('./errors.js');

// Roles, lowest first. A role may do everything the roles below it may do.
const RANK = { viewer: 1, accountant: 2, admin: 3 };

// The principal behind the request's API key: { userId, orgId, role }. Throws 401 without a valid key.
function authenticate(req, apiKeys) {
  const header = req.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer ([\x21-\x7e]{1,200})$/.exec(header) : null;
  const principal = match ? apiKeys.lookup(match[1]) : null;
  if (!principal) throw new ApiError(401, 'unauthenticated', 'a valid API key is required');
  return principal;
}

// Throws 403 unless the principal has at least this role.
function requireRole(principal, role) {
  if ((RANK[principal.role] ?? 0) < RANK[role]) throw forbidden(`this needs the ${role} role`);
}

// A record of the principal's organisation. A record of another organisation is answered exactly like a missing
// one (404), so that ids of other tenants cannot be probed.
async function loadOwned(store, collection, id, principal, what) {
  const record = await store.get(collection, id);
  if (!record || record.orgId !== principal.orgId) throw notFound(what);
  return record;
}

module.exports = { authenticate, requireRole, loadOwned, RANK };
