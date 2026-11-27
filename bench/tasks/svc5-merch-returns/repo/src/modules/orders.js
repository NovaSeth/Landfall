'use strict';
// Orders come from the storefront (rows in the "orders" table); the back office only reads them.
const { problems } = require('../http.js');
const { toCents, fromCents, allocate } = require('../money.js');
const { pageParams, pageOf, done } = require('../pagination.js');

// What the customer paid for each line, in cents: the order-level discount is spread over the lines in proportion
// to their subtotals, in whole cents that add up to the order total.
function paidCents(order) {
  const subtotals = order.lines.map((l) => toCents(l.unitPrice) * l.quantity);
  const subtotal = subtotals.reduce((a, b) => a + b, 0);
  return allocate(subtotal - toCents(order.discount), subtotals);
}

function orderView(order) {
  const paid = paidCents(order);
  const subtotal = order.lines.reduce((sum, l) => sum + toCents(l.unitPrice) * l.quantity, 0);
  return {
    id: order.id,
    customerId: order.customerId,
    status: order.status,
    placedAt: order.placedAt,
    deliveredAt: order.deliveredAt,
    currency: order.currency,
    lines: order.lines.map((l, i) => ({ lineId: l.lineId, sku: l.sku, name: l.name, unitPrice: l.unitPrice, quantity: l.quantity, paid: fromCents(paid[i]) })),
    subtotal: fromCents(subtotal),
    discount: order.discount,
    total: fromCents(subtotal - toCents(order.discount)),
  };
}

// The order if this user may see it (staff: every order; customers: their own), otherwise null.
async function visibleOrder(db, user, id) {
  if (typeof id !== 'string') return null;
  const order = await db.table('orders').get(id);
  if (!order || (user.role === 'customer' && order.customerId !== user.id)) return null;
  return order;
}

function register(router, { db }) {
  const orders = db.table('orders');

  router.add('GET', '/orders', async ({ user, query }) => {
    const { errors, ...page } = pageParams(query);
    done(errors);
    const rows = await orders.select((o) => user.role === 'staff' || o.customerId === user.id);
    return { status: 200, body: pageOf(rows, page, orderView, (o) => o.placedAt) };
  });

  router.add('GET', '/orders/:id', async ({ user, params }) => {
    const order = await visibleOrder(db, user, params.id);
    if (!order) throw problems.notFound();
    return { status: 200, body: orderView(order) };
  });
}

module.exports = { register, paidCents, orderView, visibleOrder };
