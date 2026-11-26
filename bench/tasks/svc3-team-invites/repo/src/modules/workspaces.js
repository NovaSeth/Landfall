'use strict';
const crypto = require('node:crypto');
const { memberOf, membershipId } = require('../lib/access.js');
const { invalidInput, conflict } = require('../lib/errors.js');
const { listParams, listPage } = require('../lib/request.js');

const present = (ctx, w, role) => ({ id: w.id, name: w.name, slug: w.slug, url: `${ctx.deps.config.publicUrl}/w/${w.slug}`, role, createdAt: w.createdAt });

async function create(ctx) {
  const user = await ctx.user();
  const body = await ctx.body();
  const fields = [];
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) fields.push({ name: 'name', reason: 'must be 1 to 100 characters' });
  if (typeof body.slug !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(body.slug)) fields.push({ name: 'slug', reason: 'must be 3 to 40 lower-case letters, digits and dashes' });
  if (fields.length) throw invalidInput(fields);
  if ((await ctx.deps.store.find('workspaces', { slug: body.slug })).length) throw conflict('this slug is taken');

  const now = ctx.now();
  const workspace = { id: `ws_${crypto.randomBytes(8).toString('hex')}`, name, slug: body.slug, createdAt: now, createdBy: user.id };
  await ctx.deps.store.insert('workspaces', workspace);
  await ctx.deps.store.insert('memberships', { id: membershipId(workspace.id, user.id), workspaceId: workspace.id, userId: user.id, role: 'owner', createdAt: now, addedBy: user.id });
  ctx.deps.logger.info('workspace.created', { workspaceId: workspace.id, actorId: user.id });
  return { status: 201, body: present(ctx, workspace, 'owner') };
}

async function list(ctx) {
  const user = await ctx.user();
  const params = listParams(ctx.query);
  const mine = await ctx.deps.store.find('memberships', { userId: user.id });
  const rows = [];
  for (const m of mine) rows.push({ ...(await ctx.deps.store.get('workspaces', m.workspaceId)), role: m.role });
  return { status: 200, body: listPage(rows, params, (w) => present(ctx, w, w.role)) };
}

async function show(ctx) {
  const user = await ctx.user();
  const membership = await memberOf(ctx, ctx.params.workspaceId, user);
  const workspace = await ctx.deps.store.get('workspaces', ctx.params.workspaceId);
  return { status: 200, body: present(ctx, workspace, membership.role) };
}

module.exports = {
  routes: [
    ['POST', '/workspaces', create],
    ['GET', '/workspaces', list],
    ['GET', '/workspaces/:workspaceId', show],
  ],
};
