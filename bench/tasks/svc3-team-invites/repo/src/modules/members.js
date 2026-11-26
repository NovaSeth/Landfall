'use strict';
const { ROLES, rank, memberOf, membershipId, requireRole, canGrant } = require('../lib/access.js');
const { invalidInput, conflict, forbidden, notFound } = require('../lib/errors.js');
const { listParams, listPage } = require('../lib/request.js');

function present(ctx, m) {
  const user = ctx.deps.users.get(m.userId);
  return { userId: m.userId, name: user ? user.name : null, email: user ? user.email : null, role: m.role, joinedAt: m.createdAt };
}

const readRole = (body) => {
  if (!ROLES.includes(body.role)) throw invalidInput([{ name: 'role', reason: `must be one of ${ROLES.join(', ')}` }]);
  return body.role;
};

async function list(ctx) {
  const user = await ctx.user();
  await memberOf(ctx, ctx.params.workspaceId, user);
  const params = listParams(ctx.query);
  const all = await ctx.deps.store.find('memberships', { workspaceId: ctx.params.workspaceId });
  return { status: 200, body: listPage(all, params, (m) => present(ctx, m)) };
}

// Adds an existing user directly. Admins and owners; nobody grants a role above their own.
async function add(ctx) {
  const user = await ctx.user();
  const mine = await memberOf(ctx, ctx.params.workspaceId, user);
  requireRole(mine, 'admin');
  const body = await ctx.body();
  const role = readRole(body);
  const target = typeof body.userId === 'string' ? ctx.deps.users.get(body.userId) : null;
  if (!target) throw invalidInput([{ name: 'userId', reason: 'is not a user' }]);
  if (!canGrant(mine.role, role)) throw forbidden(`a ${mine.role} cannot make someone ${role}`);
  const membership = { id: membershipId(ctx.params.workspaceId, target.id), workspaceId: ctx.params.workspaceId, userId: target.id, role, createdAt: ctx.now(), addedBy: user.id };
  if (!(await ctx.deps.store.insert('memberships', membership))) throw conflict('already a member');
  ctx.deps.logger.info('member.added', { workspaceId: membership.workspaceId, userId: target.id, role, actorId: user.id });
  return { status: 201, body: present(ctx, membership) };
}

async function loadTarget(ctx, mine) {
  const target = await ctx.deps.store.get('memberships', membershipId(ctx.params.workspaceId, ctx.params.userId));
  if (!target) throw notFound('member');
  if (rank(target.role) > rank(mine.role)) throw forbidden('you cannot change someone above your own role');
  return target;
}

async function ownersLeft(ctx, without) {
  const owners = await ctx.deps.store.find('memberships', { workspaceId: ctx.params.workspaceId, role: 'owner' });
  return owners.filter((o) => o.userId !== without).length;
}

async function change(ctx) {
  const user = await ctx.user();
  const mine = await memberOf(ctx, ctx.params.workspaceId, user);
  requireRole(mine, 'admin');
  const target = await loadTarget(ctx, mine);
  const role = readRole(await ctx.body());
  if (!canGrant(mine.role, role)) throw forbidden(`a ${mine.role} cannot make someone ${role}`);
  if (target.role === 'owner' && role !== 'owner' && (await ownersLeft(ctx, target.userId)) === 0) throw conflict('a workspace needs an owner');
  const updated = await ctx.deps.store.update('memberships', target.id, { role });
  ctx.deps.logger.info('member.role_changed', { workspaceId: target.workspaceId, userId: target.userId, role, actorId: user.id });
  return { status: 200, body: present(ctx, updated) };
}

// Admins remove others (not above their own role); anyone may leave.
async function remove(ctx) {
  const user = await ctx.user();
  const mine = await memberOf(ctx, ctx.params.workspaceId, user);
  if (ctx.params.userId !== user.id) requireRole(mine, 'admin');
  const target = await loadTarget(ctx, mine);
  if (target.role === 'owner' && (await ownersLeft(ctx, target.userId)) === 0) throw conflict('a workspace needs an owner');
  await ctx.deps.store.remove('memberships', target.id);
  ctx.deps.logger.info('member.removed', { workspaceId: target.workspaceId, userId: target.userId, actorId: user.id });
  return { status: 204 };
}

module.exports = {
  routes: [
    ['GET', '/workspaces/:workspaceId/members', list],
    ['POST', '/workspaces/:workspaceId/members', add],
    ['PATCH', '/workspaces/:workspaceId/members/:userId', change],
    ['DELETE', '/workspaces/:workspaceId/members/:userId', remove],
  ],
};
