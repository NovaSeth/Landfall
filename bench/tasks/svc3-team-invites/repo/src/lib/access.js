'use strict';
const { unauthorized, forbidden, notFound } = require('./errors.js');
const { digestOf } = require('./secrets.js');

// Workspace roles, lowest first.
const ROLES = ['guest', 'member', 'admin', 'owner'];
const rank = (role) => ROLES.indexOf(role);

// The signed-in user: a browser session or a personal access token (tsp_...). 401 otherwise.
async function signedIn(ctx) {
  const header = ctx.req.headers.authorization;
  const match = typeof header === 'string' ? /^Bearer ([\x21-\x7e]{1,200})$/.exec(header) : null;
  if (!match) throw unauthorized();
  const { sessions, store, users } = ctx.deps;
  let userId = null;
  if (match[1].startsWith('tsp_')) {
    const [pat] = await store.find('tokens', { digest: digestOf(match[1]) });
    userId = pat ? pat.userId : null;
  } else {
    userId = sessions.verify(match[1]);
  }
  const user = userId ? users.get(userId) : null;
  if (!user) throw unauthorized();
  return user;
}

const membershipId = (workspaceId, userId) => `${workspaceId}:${userId}`;

// The user's membership of a workspace. For someone who is not a member the workspace does not exist (404).
async function memberOf(ctx, workspaceId, user) {
  const membership = await ctx.deps.store.get('memberships', membershipId(workspaceId, user.id));
  if (!membership) throw notFound('workspace');
  return membership;
}

// 403 unless the membership has at least this role.
function requireRole(membership, role) {
  if (rank(membership.role) < rank(role)) throw forbidden();
}

// Whether someone with role `actor` may give role `role` to somebody: never above their own, and only an owner makes
// owners. (An admin can make admins, members and guests.)
const canGrant = (actor, role) => rank(role) >= 0 && rank(role) <= rank(actor) && (role !== 'owner' || actor === 'owner');

module.exports = { ROLES, rank, signedIn, memberOf, membershipId, requireRole, canGrant };
