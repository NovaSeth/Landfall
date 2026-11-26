'use strict';
const { requireRole, atLeast } = require('../lib/auth.js');
const { notFound, invalid } = require('../lib/http.js');
const { contactFor } = require('../lib/privacy.js');
const { formatMinor } = require('../lib/money.js');
const { localDateTime } = require('../lib/dates.js');
const { pageQuery, pageOf } = require('../lib/paging.js');

const STATUSES = ['pending', 'paid', 'shipped', 'cancelled', 'refunded'];
const byPlacedAt = (a, b) => (a.placedAt < b.placedAt ? -1 : a.placedAt > b.placedAt ? 1 : a.id < b.id ? -1 : 1);

// An order as a staff member sees it. Packers get what they need to pack and ship, and no customer contact details.
function present(member, shop, order, customer) {
  const view = {
    id: order.id,
    number: order.number,
    placedAt: order.placedAt,
    placedAtLocal: localDateTime(shop.timeZone, order.placedAt),
    status: order.status,
    items: order.items.map((i) => ({ sku: i.sku, title: i.title, quantity: i.quantity })),
    total: formatMinor(order.totalCents, shop.currency),
    currency: shop.currency,
    shipping: order.shipping,
    note: order.note ?? null,
  };
  if (atLeast(member, 'support') && customer) view.customer = { id: customer.id, name: customer.name, ...contactFor(member, customer) };
  return view;
}

async function list(ctx) {
  const member = ctx.member();
  requireRole(member, 'packer');
  const paging = pageQuery(ctx.query);
  const { store } = ctx.deps;
  const where = { shopId: member.shopId };
  if (ctx.query.has('status')) {
    const status = ctx.query.get('status');
    if (!STATUSES.includes(status)) throw invalid({ status: `must be one of ${STATUSES.join(', ')}` });
    where.status = status;
  }
  const shop = await store.get('shops', member.shopId);
  const page = pageOf((await store.list('orders', where)).sort(byPlacedAt), paging);
  // One round trip for all the customers on the page, not one per order.
  const customers = await store.getMany('customers', [...new Set(page.data.map((o) => o.customerId))]);
  return { status: 200, json: { ...page, data: page.data.map((o) => present(member, shop, o, customers.get(o.customerId))) } };
}

async function show(ctx, id) {
  const member = ctx.member();
  requireRole(member, 'packer');
  const { store } = ctx.deps;
  const order = await store.get('orders', id);
  if (!order || order.shopId !== member.shopId) throw notFound();
  const shop = await store.get('shops', member.shopId);
  const customer = await store.get('customers', order.customerId);
  return { status: 200, json: present(member, shop, order, customer) };
}

module.exports = {
  STATUSES,
  routes: [
    ['GET', /^\/orders$/, list],
    ['GET', /^\/orders\/([^/]+)$/, show],
  ],
};
