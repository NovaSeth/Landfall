'use strict';
const { requireRole } = require('../lib/auth.js');
const { notFound } = require('../lib/http.js');
const { contactFor } = require('../lib/privacy.js');
const { formatMinor } = require('../lib/money.js');
const { pageQuery, pageOf } = require('../lib/paging.js');

const present = (member, shop, c) => ({ id: c.id, name: c.name, ...contactFor(member, c), createdAt: c.createdAt, lifetimeValue: formatMinor(c.lifetimeValueCents, shop.currency), currency: shop.currency });
const byCreatedAt = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

async function list(ctx) {
  const member = ctx.member();
  requireRole(member, 'support');
  const paging = pageQuery(ctx.query);
  const { store } = ctx.deps;
  const shop = await store.get('shops', member.shopId);
  const page = pageOf((await store.list('customers', { shopId: member.shopId })).sort(byCreatedAt), paging);
  return { status: 200, json: { ...page, data: page.data.map((c) => present(member, shop, c)) } };
}

async function show(ctx, id) {
  const member = ctx.member();
  requireRole(member, 'support');
  const { store } = ctx.deps;
  const customer = await store.get('customers', id);
  if (!customer || customer.shopId !== member.shopId) throw notFound();
  const shop = await store.get('shops', member.shopId);
  return { status: 200, json: present(member, shop, customer) };
}

module.exports = {
  byCreatedAt,
  routes: [
    ['GET', /^\/customers$/, list],
    ['GET', /^\/customers\/([^/]+)$/, show],
  ],
};
