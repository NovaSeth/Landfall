'use strict';
// Returns: like exchanges, but the customer sends units back for their money. When staff approve a return, the
// service refunds what the customer paid for those units through payments.refund.
const crypto = require('node:crypto');
const { problems } = require('../http.js');
const { fromCents, toCents } = require('../money.js');
const { withinDays, iso } = require('../dates.js');
const { pageParams, pageOf, done } = require('../pagination.js');
const { visibleOrder } = require('./orders.js');

const KIND = 'return';
const STATUSES = ['requested', 'refunded', 'declined', 'cancelled'];
const WINDOW_DAYS = 30;

const newId = () => `rt_${crypto.randomBytes(9).toString('hex')}`;

function text(errors, pointer, value, max) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    errors.push({ pointer, detail: `must be text of 1 to ${max} characters` });
    return undefined;
  }
  return value.trim();
}

function register(router, { db, clock, events, payments }) {
  const returns = db.table('returns');
  const orders = db.table('orders');

  const view = (r) => ({
    id: r.id,
    orderId: r.orderId,
    lineId: r.lineId,
    quantity: r.quantity,
    reason: r.reason,
    status: r.status,
    customerId: r.customerId,
    createdAt: r.createdAt,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt,
    declineReason: r.declineReason,
    currency: r.currency,
    refundAmount: r.refundAmount,
    refundId: r.refundId,
  });

  const publish = (event, r, at) =>
    events.publish(`${KIND}.${event}`, { id: r.id, orderId: r.orderId, lineId: r.lineId, quantity: r.quantity, at });

  async function load(user, id) {
    const r = await returns.get(id);
    if (!r || (user.role === 'customer' && r.customerId !== user.id)) throw problems.notFound();
    return r;
  }

  async function unitsTaken(orderId, lineId) {
    const rows = await returns.select((r) => r.orderId === orderId && r.lineId === lineId && (r.status === 'requested' || r.status === 'refunded'));
    return rows.reduce((sum, r) => sum + r.quantity, 0);
  }

  router.add('POST', '/returns', async ({ user, body }) => {
    if (user.role !== 'customer') throw problems.forbidden('only customers ask for returns');
    const errors = [];
    const order = await visibleOrder(db, user, body.orderId);
    if (!order) errors.push({ pointer: '/orderId', detail: 'no such order' });
    const line = order ? order.lines.find((l) => l.lineId === body.lineId) : undefined;
    if (order && !line) errors.push({ pointer: '/lineId', detail: 'no such line on this order' });
    const quantity = body.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1) errors.push({ pointer: '/quantity', detail: 'must be a whole number of at least 1' });
    const reason = text(errors, '/reason', body.reason, 500);
    done(errors);

    if (!order.deliveredAt) throw problems.conflict('the order has not been delivered yet');
    if (!withinDays(order.deliveredAt, clock.now(), WINDOW_DAYS)) throw problems.conflict(`returns are possible for ${WINDOW_DAYS} days after delivery`);

    const r = await (async () => {
      const left = line.quantity - (await unitsTaken(order.id, line.lineId));
      if (quantity > left) throw problems.validation([{ pointer: '/quantity', detail: `only ${left} unit(s) of this line can still be returned` }]);
      const estimate = toCents(line.unitPrice) * quantity;
      const row = {
        id: newId(),
        orderId: order.id,
        lineId: line.lineId,
        quantity,
        reason,
        status: 'requested',
        customerId: user.id,
        createdAt: iso(clock.now()),
        decidedBy: null,
        decidedAt: null,
        declineReason: null,
        currency: order.currency,
        refundCents: estimate,
        refundAmount: fromCents(estimate),
        refundId: null,
      };
      await returns.insert(row);
      return row;
    })();
    await publish('requested', r, r.createdAt);
    return { status: 201, body: view(r) };
  });

  router.add('GET', '/returns', async ({ user, query }) => {
    const { errors, ...page } = pageParams(query);
    const status = query.get('status');
    if (status !== null && !STATUSES.includes(status)) errors.push({ parameter: 'status', detail: `must be one of ${STATUSES.join(', ')}` });
    done(errors);
    const rows = await returns.select((r) => (user.role === 'staff' || r.customerId === user.id) && (status === null || r.status === status));
    return { status: 200, body: pageOf(rows, page, view) };
  });

  router.add('GET', '/returns/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.id)) }));

  router.add('POST', '/returns/:id/approve', async ({ user, params }) => {
    const current = await load(user, params.id);
    if (user.role !== 'staff') throw problems.forbidden('only staff decide returns');
    if (current.status !== 'requested') throw problems.conflict('only a requested return can be approved');
    const order = await orders.get(current.orderId);
    const at = iso(clock.now());
    await returns.update(current.id, { status: 'refunded', decidedBy: user.id, decidedAt: at });
    const refund = await payments.refund({ paymentId: order.paymentId, amount: current.refundAmount, currency: order.currency, reference: current.id });
    const refunded = await returns.update(current.id, { refundId: String(refund.refundId) });
    await publish('refunded', refunded, at);
    return { status: 200, body: view(refunded) };
  }, { optionalBody: true });

  router.add('POST', '/returns/:id/decline', async ({ user, params, body }) => {
    await load(user, params.id);
    if (user.role !== 'staff') throw problems.forbidden('only staff decide returns');
    const errors = [];
    const declineReason = text(errors, '/reason', body.reason, 500);
    done(errors);
    const at = iso(clock.now());
    const r = await returns.updateWhere(params.id, { status: 'requested' }, { status: 'declined', decidedBy: user.id, decidedAt: at, declineReason });
    if (!r) throw problems.conflict('only a requested return can be declined');
    await publish('declined', r, at);
    return { status: 200, body: view(r) };
  }, { optionalBody: true });

  router.add('POST', '/returns/:id/cancel', async ({ user, params }) => {
    const current = await load(user, params.id);
    if (current.customerId !== user.id) throw problems.forbidden('only the customer cancels a return');
    const at = iso(clock.now());
    const r = await returns.updateWhere(params.id, { status: 'requested' }, { status: 'cancelled' });
    if (!r) throw problems.conflict('only a requested return can be cancelled');
    await publish('cancelled', r, at);
    return { status: 200, body: view(r) };
  }, { optionalBody: true });
}

module.exports = { register };
