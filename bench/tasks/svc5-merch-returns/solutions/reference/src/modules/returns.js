'use strict';
// Returns: like exchanges, but the customer sends units back for their money. When staff approve a return, the
// service refunds what the customer paid for those units through payments.refund.
const crypto = require('node:crypto');
const { Problem, problems } = require('../http.js');
const { fromCents } = require('../money.js');
const { withinDays, iso } = require('../dates.js');
const { pageParams, pageOf, done } = require('../pagination.js');
const { visibleOrder, paidCents } = require('./orders.js');
const { unitsHeld, lineLock } = require('./units.js');

const KIND = 'return';
// "refunding" is held only while the payment provider is being asked; it keeps a second approval out.
const STATUSES = ['requested', 'refunding', 'refunded', 'declined', 'cancelled'];
const WINDOW_DAYS = 30;

const newId = () => `rt_${crypto.randomBytes(9).toString('hex')}`;

function text(errors, pointer, value, max) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    errors.push({ pointer, detail: `must be text of 1 to ${max} characters` });
    return undefined;
  }
  return value.trim();
}

function register(router, { db, clock, events, payments, logger }) {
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

  // What the customer paid for `quantity` units of the line, in cents. The cumulative share of the line's paid amount
  // (units refunded so far plus these, rounded to the cent) minus what earlier refunds of the line paid out: refunds of
  // a line add up to exactly what was paid for it once every unit is back, never more, and each is within a cent of
  // its share however many units the line has (rounding each return on its own would pile the error onto the last).
  async function refundCents(order, lineId, quantity, excludeId) {
    const index = order.lines.findIndex((l) => l.lineId === lineId);
    const line = order.lines[index];
    const paid = paidCents(order)[index];
    const refunded = await returns.select((r) => r.orderId === order.id && r.lineId === lineId && r.status === 'refunded' && r.id !== excludeId);
    const units = refunded.reduce((sum, r) => sum + r.quantity, 0);
    const cents = refunded.reduce((sum, r) => sum + r.refundCents, 0);
    const after = Math.min(line.quantity, units + quantity);
    // round(paid * after / quantity) in integers, half up.
    const cumulative = after >= line.quantity ? paid : Math.floor((2 * paid * after + line.quantity) / (2 * line.quantity));
    return Math.max(0, cumulative - cents);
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

    const r = await db.lock(lineLock(order.id, line.lineId), async () => {
      const left = line.quantity - (await unitsHeld(db, order.id, line.lineId));
      if (quantity > left) throw problems.validation([{ pointer: '/quantity', detail: `only ${left} unit(s) of this line can still be returned` }]);
      const estimate = await refundCents(order, line.lineId, quantity, null);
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
    });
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

  // Approve = refund. The return is claimed (requested -> refunding) before the provider is asked, so a second
  // approval cannot refund again; a refused or failed refund puts it back to requested, so it can be retried.
  router.add('POST', '/returns/:id/approve', async ({ user, params }) => {
    const current = await load(user, params.id);
    if (user.role !== 'staff') throw problems.forbidden('only staff decide returns');
    const order = await orders.get(current.orderId);
    const refunded = await db.lock(lineLock(current.orderId, current.lineId), async () => {
      const claimed = await returns.updateWhere(current.id, { status: 'requested' }, { status: 'refunding' });
      if (!claimed) throw problems.conflict('only a requested return can be approved');
      const cents = await refundCents(order, claimed.lineId, claimed.quantity, claimed.id);
      let refund;
      try {
        refund = await payments.refund({ paymentId: order.paymentId, amount: fromCents(cents), currency: order.currency, reference: claimed.id });
      } catch (error) {
        await returns.updateWhere(claimed.id, { status: 'refunding' }, { status: 'requested' });
        logger.warn('refund failed', { returnId: claimed.id, error: String(error && error.message) });
        throw new Problem(502, 'payment-failed', 'The refund could not be made', { detail: 'the payment provider did not refund; try again later' });
      }
      const at = iso(clock.now());
      return returns.updateWhere(claimed.id, { status: 'refunding' }, {
        status: 'refunded',
        refundCents: cents,
        refundAmount: fromCents(cents),
        refundId: String(refund && refund.refundId),
        decidedBy: user.id,
        decidedAt: at,
      });
    });
    await publish('refunded', refunded, refunded.decidedAt);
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
