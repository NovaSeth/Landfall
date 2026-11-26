'use strict';
const crypto = require('node:crypto');
const { newSecret, digestOf } = require('../lib/secrets.js');
const { invalidInput, notFound } = require('../lib/errors.js');
const { listParams, listPage } = require('../lib/request.js');

// Personal access tokens: an API key a user makes for scripts. The token is shown once, in the response that creates
// it; the store keeps only its digest, lists never show it, and logs name only the id.
const present = (t) => ({ id: t.id, name: t.name, createdAt: t.createdAt });

async function create(ctx) {
  const user = await ctx.user();
  const body = await ctx.body();
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) throw invalidInput([{ name: 'name', reason: 'must be 1 to 100 characters' }]);
  const token = newSecret('tsp');
  const record = { id: `pat_${crypto.randomBytes(8).toString('hex')}`, userId: user.id, name, digest: digestOf(token), createdAt: ctx.now() };
  await ctx.deps.store.insert('tokens', record);
  ctx.deps.logger.info('token.created', { tokenId: record.id, userId: user.id });
  return { status: 201, body: { ...present(record), token } };
}

async function list(ctx) {
  const user = await ctx.user();
  const params = listParams(ctx.query);
  return { status: 200, body: listPage(await ctx.deps.store.find('tokens', { userId: user.id }), params, present) };
}

async function revoke(ctx) {
  const user = await ctx.user();
  const record = await ctx.deps.store.get('tokens', ctx.params.tokenId);
  if (!record || record.userId !== user.id) throw notFound('token');
  await ctx.deps.store.remove('tokens', record.id);
  ctx.deps.logger.info('token.revoked', { tokenId: record.id, userId: user.id });
  return { status: 204 };
}

module.exports = {
  routes: [
    ['POST', '/me/tokens', create],
    ['GET', '/me/tokens', list],
    ['DELETE', '/me/tokens/:tokenId', revoke],
  ],
};
