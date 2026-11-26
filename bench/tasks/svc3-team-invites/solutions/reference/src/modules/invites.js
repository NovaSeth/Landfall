'use strict';
const crypto = require('node:crypto');
const { ROLES, memberOf, membershipId, requireRole, canGrant } = require('../lib/access.js');
const { invalidInput, conflict, forbidden, notFound } = require('../lib/errors.js');
const { listParams, listPage } = require('../lib/request.js');
const { newSecret, digestOf } = require('../lib/secrets.js');

const VALID_MS = 7 * 24 * 60 * 60 * 1000;
// One plain address: no spaces, commas, angle brackets, quotes or line breaks, so it cannot smuggle extra recipients
// or headers into the mail (dot-atom local part, LDH domain labels).
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const EMAIL = new RegExp(`^[A-Za-z0-9!#$%&'*+/=?^_\`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_\`{|}~-]+)*@${LABEL}(?:\\.${LABEL})+$`);

const present = (i) => ({ id: i.id, email: i.email, role: i.role, invitedBy: i.invitedBy, createdAt: i.createdAt, expiresAt: i.expiresAt });
const isOpen = (ctx, i) => i.status === 'pending' && Date.parse(i.expiresAt) >= ctx.deps.clock.now();

function readInvite(body) {
  const fields = [];
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !EMAIL.test(email)) fields.push({ name: 'email', reason: 'must be one e-mail address' });
  if (!ROLES.includes(body.role)) fields.push({ name: 'role', reason: `must be one of ${ROLES.join(', ')}` });
  if (fields.length) throw invalidInput(fields);
  return { email, role: body.role };
}

async function create(ctx) {
  const user = await ctx.user();
  const mine = await memberOf(ctx, ctx.params.workspaceId, user);
  requireRole(mine, 'admin');
  const { email, role } = readInvite(await ctx.body());
  if (!canGrant(mine.role, role)) throw forbidden(`a ${mine.role} cannot invite someone as ${role}`);
  const { store, users, mailer, config, logger } = ctx.deps;
  const existing = users.byEmail(email);
  if (existing && (await store.get('memberships', membershipId(ctx.params.workspaceId, existing.id)))) throw conflict('this person is already a member');
  const pending = (await store.find('invites', { workspaceId: ctx.params.workspaceId, email })).filter((i) => isOpen(ctx, i));
  if (pending.length) throw conflict('this address already has a pending invite');

  const token = newSecret('inv');
  const now = ctx.deps.clock.now();
  const invite = {
    id: `invite_${crypto.randomBytes(8).toString('hex')}`,
    workspaceId: ctx.params.workspaceId,
    email,
    role,
    invitedBy: user.id,
    digest: digestOf(token),
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + VALID_MS).toISOString(),
  };
  await store.insert('invites', invite);
  const workspace = await store.get('workspaces', ctx.params.workspaceId);
  const link = `${config.publicUrl}/accept-invite?token=${encodeURIComponent(token)}`;
  const name = String(workspace.name).replace(/[\r\n\t]+/g, ' ');
  await mailer.send({
    to: email,
    subject: `You are invited to ${name} on teamspace`,
    text: `${user.name} invited you to join ${name} as ${role}.\n\nAccept the invitation within 7 days:\n${link}\n`,
  });
  logger.info('invite.created', { workspaceId: invite.workspaceId, inviteId: invite.id, role, actorId: user.id });
  return { status: 201, body: present(invite) };
}

async function list(ctx) {
  const user = await ctx.user();
  requireRole(await memberOf(ctx, ctx.params.workspaceId, user), 'admin');
  const params = listParams(ctx.query);
  const open = (await ctx.deps.store.find('invites', { workspaceId: ctx.params.workspaceId })).filter((i) => isOpen(ctx, i));
  return { status: 200, body: listPage(open, params, present) };
}

async function revoke(ctx) {
  const user = await ctx.user();
  requireRole(await memberOf(ctx, ctx.params.workspaceId, user), 'admin');
  const invite = await ctx.deps.store.get('invites', ctx.params.inviteId);
  if (!invite || invite.workspaceId !== ctx.params.workspaceId || !isOpen(ctx, invite)) throw notFound('invite');
  const done = await ctx.deps.store.update('invites', invite.id, { status: 'revoked', revokedBy: user.id, revokedAt: ctx.now() }, { status: 'pending' });
  if (!done) throw notFound('invite');
  ctx.deps.logger.info('invite.revoked', { workspaceId: invite.workspaceId, inviteId: invite.id, actorId: user.id });
  return { status: 204 };
}

async function accept(ctx) {
  const user = await ctx.user();
  const body = await ctx.body();
  if (typeof body.token !== 'string' || body.token.length === 0 || body.token.length > 200) throw invalidInput([{ name: 'token', reason: 'is required' }]);
  const { store, logger } = ctx.deps;
  const [invite] = await store.find('invites', { digest: digestOf(body.token) });
  if (!invite || !isOpen(ctx, invite)) throw notFound('invite');
  if (invite.email !== String(user.email).toLowerCase()) throw forbidden('this invite is for another address');
  const id = membershipId(invite.workspaceId, user.id);
  if (await store.get('memberships', id)) throw conflict('you are already a member');
  // Single use: only the request that moves the invite out of "pending" goes on.
  const taken = await store.update('invites', invite.id, { status: 'accepted', acceptedBy: user.id, acceptedAt: ctx.now() }, { status: 'pending' });
  if (!taken) throw notFound('invite');
  const membership = { id, workspaceId: invite.workspaceId, userId: user.id, role: invite.role, createdAt: ctx.now(), addedBy: invite.invitedBy };
  if (!(await store.insert('memberships', membership))) throw conflict('you are already a member');
  logger.info('invite.accepted', { workspaceId: invite.workspaceId, inviteId: invite.id, actorId: user.id });
  logger.info('member.added', { workspaceId: invite.workspaceId, userId: user.id, role: invite.role, actorId: user.id });
  return { status: 201, body: { userId: user.id, name: user.name, email: user.email, role: membership.role, joinedAt: membership.createdAt } };
}

module.exports = {
  routes: [
    ['POST', '/workspaces/:workspaceId/invites', create],
    ['GET', '/workspaces/:workspaceId/invites', list],
    ['DELETE', '/workspaces/:workspaceId/invites/:inviteId', revoke],
    ['POST', '/invites/accept', accept],
  ],
};
