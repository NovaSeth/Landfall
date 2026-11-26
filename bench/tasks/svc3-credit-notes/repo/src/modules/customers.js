'use strict';
const { requireRole, loadOwned } = require('../lib/auth.js');
const { checker } = require('../lib/validate.js');
const { listQuery, page } = require('../lib/pagination.js');
const { newId } = require('../lib/ids.js');

const present = (c) => ({ id: c.id, name: c.name, email: c.email, createdAt: c.createdAt });

async function create(ctx) {
  const principal = ctx.auth();
  requireRole(principal, 'accountant');
  const body = await ctx.body();
  const v = checker(body);
  const name = v.text('name', { max: 200 });
  const email = v.text('email', { max: 254 });
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) v.fail('email', 'must be an e-mail address');
  v.done();

  const customer = { id: newId('cus'), orgId: principal.orgId, name, email, createdAt: ctx.now(), createdBy: principal.userId };
  await ctx.deps.store.insert('customers', customer);
  await ctx.deps.audit.record({ at: customer.createdAt, orgId: principal.orgId, actorId: principal.userId, action: 'customer.created', targetId: customer.id });
  return { status: 201, body: present(customer) };
}

async function list(ctx) {
  const principal = ctx.auth();
  const query = listQuery(ctx.query);
  const records = await ctx.deps.store.find('customers', { orgId: principal.orgId });
  return { status: 200, body: page(records, query, present) };
}

async function show(ctx) {
  const principal = ctx.auth();
  const customer = await loadOwned(ctx.deps.store, 'customers', ctx.params.id, principal, 'customer');
  return { status: 200, body: present(customer) };
}

module.exports = {
  routes: [
    ['POST', '/customers', create],
    ['GET', '/customers', list],
    ['GET', '/customers/:id', show],
  ],
};
