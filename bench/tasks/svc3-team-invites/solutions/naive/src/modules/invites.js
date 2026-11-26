'use strict';
const { ROLES, memberOf, membershipId } = require('../lib/access.js');
const { invalidInput, conflict, forbidden, notFound } = require('../lib/errors.js');
const { listParams, listPage } = require('../lib/request.js');

const WEEK = 7 * 24 * 60 * 60 * 1000;
const present = (i) => ({ ...i });
const open = (ctx, i) => i.status !== 'revoked' && i.status !== 'accepted' && Date.parse(i.expiresAt) >= ctx.deps.clock.now();

async function create(ctx) {
  const user = await ctx.user();
  await memberOf(ctx, ctx.params.workspaceId, user);
  const body = await ctx.body();
  const fields = [];
  if (typeof body.email !== 'string' || !body.email.includes('@')) fields.push({ name: 'email', reason: 'must be an e-mail address' });
  if (!ROLES.includes(body.role)) fields.push({ name: 'role', reason: 'unknown role' });
  if (fields.length) throw invalidInput(fields);
  const email = body.email.toLowerCase();
  const { store, users, mailer, config } = ctx.deps;
  const existing = users.byEmail(email);
  if (existing && (await store.get('memberships', membershipId(ctx.params.workspaceId, existing.id)))) throw conflict('already a member');
  if ((await store.find('invites', { workspaceId: ctx.params.workspaceId, email })).some((i) => open(ctx, i))) throw conflict('already invited');

  const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const now = ctx.deps.clock.now();
  const invite = { id: `invite_${Math.random().toString(36).slice(2)}`, workspaceId: ctx.params.workspaceId, email, role: body.role, invitedBy: user.id, token, status: 'pending', createdAt: new Date(now).toISOString(), expiresAt: new Date(now + WEEK).toISOString() };
  await store.insert('invites', invite);
  const forwarded = ctx.req.headers['x-forwarded-host'];
  const base = forwarded ? `https://${forwarded}` : config.publicUrl;
  await mailer.send({ to: email, subject: 'You are invited', text: `Join here: ${base}/accept-invite?token=${token}` });
  ctx.deps.logger.info('invite.created', { workspaceId: invite.workspaceId, inviteId: invite.id, actorId: user.id, token });
  return { status: 201, body: present(invite) };
}

async function list(ctx) {
  const user = await ctx.user();
  await memberOf(ctx, ctx.params.workspaceId, user);
  const all = (await ctx.deps.store.find('invites', { workspaceId: ctx.params.workspaceId })).filter((i) => open(ctx, i));
  return { status: 200, body: listPage(all, listParams(ctx.query), present) };
}

async function revoke(ctx) {
  const user = await ctx.user();
  await memberOf(ctx, ctx.params.workspaceId, user);
  const invite = await ctx.deps.store.get('invites', ctx.params.inviteId);
  if (!invite) throw notFound('invite');
  await ctx.deps.store.update('invites', invite.id, { status: 'revoked' });
  return { status: 204 };
}

async function accept(ctx) {
  const user = await ctx.user();
  const body = await ctx.body();
  const [invite] = await ctx.deps.store.find('invites', { token: body.token });
  if (!invite || invite.status === 'revoked' || Date.parse(invite.expiresAt) < ctx.deps.clock.now()) throw notFound('invite');
  if (invite.email !== user.email) throw forbidden('wrong address');
  const membership = { id: membershipId(invite.workspaceId, user.id), workspaceId: invite.workspaceId, userId: user.id, role: invite.role, createdAt: ctx.now(), addedBy: invite.invitedBy };
  if (!(await ctx.deps.store.insert('memberships', membership))) throw conflict('already a member');
  await ctx.deps.store.update('invites', invite.id, { status: 'accepted' });
  ctx.deps.logger.info('member.added', { workspaceId: invite.workspaceId, userId: user.id, role: invite.role, actorId: user.id });
  return { status: 201, body: { userId: user.id, name: user.name, email: user.email, role: invite.role, joinedAt: membership.createdAt } };
}

module.exports = {
  routes: [
    ['POST', '/workspaces/:workspaceId/invites', create],
    ['GET', '/workspaces/:workspaceId/invites', list],
    ['DELETE', '/workspaces/:workspaceId/invites/:inviteId', revoke],
    ['POST', '/invites/accept', accept],
  ],
};
