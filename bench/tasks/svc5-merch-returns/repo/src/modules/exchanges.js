'use strict';
// Exchanges: a customer swaps units of a delivered order line for another SKU (size, colour). Staff approve or
// decline. See docs/spec.md.
const crypto = require('node:crypto');
const { problems } = require('../http.js');
const { withinDays, iso } = require('../dates.js');
const { pageParams, pageOf, done } = require('../pagination.js');
const { visibleOrder } = require('./orders.js');

const KIND = 'exchange';
const STATUSES = ['requested', 'approved', 'declined', 'cancelled'];
const OPEN = ['requested', 'approved']; // exchanges that hold units of their line
const WINDOW_DAYS = 30;

const newId = () => `ex_${crypto.randomBytes(9).toString('hex')}`;

function text(errors, pointer, value, max) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    errors.push({ pointer, detail: `must be text of 1 to ${max} characters` });
    return undefined;
  }
  return value.trim();
}

function register(router, { db, clock, events }) {
  const exchanges = db.table('exchanges');

  const view = (x) => ({
    id: x.id,
    orderId: x.orderId,
    lineId: x.lineId,
    quantity: x.quantity,
    newSku: x.newSku,
    reason: x.reason,
    status: x.status,
    customerId: x.customerId,
    createdAt: x.createdAt,
    decidedBy: x.decidedBy,
    decidedAt: x.decidedAt,
    declineReason: x.declineReason,
  });

  const publish = (event, x, at) =>
    events.publish(`${KIND}.${event}`, { id: x.id, orderId: x.orderId, lineId: x.lineId, quantity: x.quantity, at });

  async function load(user, id) {
    const x = await exchanges.get(id);
    if (!x || (user.role === 'customer' && x.customerId !== user.id)) throw problems.notFound();
    return x;
  }

  // Units of the line held by open exchanges.
  async function unitsTaken(orderId, lineId) {
    const rows = await exchanges.select((x) => x.orderId === orderId && x.lineId === lineId && OPEN.includes(x.status));
    return rows.reduce((sum, x) => sum + x.quantity, 0);
  }

  router.add('POST', '/exchanges', async ({ user, body }) => {
    if (user.role !== 'customer') throw problems.forbidden('only customers ask for exchanges');
    const errors = [];
    const order = await visibleOrder(db, user, body.orderId);
    if (!order) errors.push({ pointer: '/orderId', detail: 'no such order' });
    const line = order ? order.lines.find((l) => l.lineId === body.lineId) : undefined;
    if (order && !line) errors.push({ pointer: '/lineId', detail: 'no such line on this order' });
    const quantity = body.quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1) errors.push({ pointer: '/quantity', detail: 'must be a whole number of at least 1' });
    const reason = text(errors, '/reason', body.reason, 500);
    const newSku = typeof body.newSku === 'string' && /^[A-Z0-9-]{3,32}$/.test(body.newSku) ? body.newSku : undefined;
    if (!newSku) errors.push({ pointer: '/newSku', detail: 'must be a SKU' });
    done(errors);

    if (!order.deliveredAt) throw problems.conflict('the order has not been delivered yet');
    if (!withinDays(order.deliveredAt, clock.now(), WINDOW_DAYS)) throw problems.conflict(`exchanges are possible for ${WINDOW_DAYS} days after delivery`);

    // The units check and the insert happen under the line's lock, so two requests cannot both take the last units.
    const x = await db.lock(`line:${order.id}:${line.lineId}`, async () => {
      const left = line.quantity - (await unitsTaken(order.id, line.lineId));
      if (quantity > left) throw problems.validation([{ pointer: '/quantity', detail: `only ${left} unit(s) of this line can still be exchanged` }]);
      const row = {
        id: newId(),
        orderId: order.id,
        lineId: line.lineId,
        quantity,
        newSku,
        reason,
        status: 'requested',
        customerId: user.id,
        createdAt: iso(clock.now()),
        decidedBy: null,
        decidedAt: null,
        declineReason: null,
      };
      await exchanges.insert(row);
      return row;
    });
    await publish('requested', x, x.createdAt);
    return { status: 201, body: view(x) };
  });

  router.add('GET', '/exchanges', async ({ user, query }) => {
    const { errors, ...page } = pageParams(query);
    const status = query.get('status');
    if (status !== null && !STATUSES.includes(status)) errors.push({ parameter: 'status', detail: `must be one of ${STATUSES.join(', ')}` });
    done(errors);
    const rows = await exchanges.select((x) => (user.role === 'staff' || x.customerId === user.id) && (status === null || x.status === status));
    return { status: 200, body: pageOf(rows, page, view) };
  });

  router.add('GET', '/exchanges/:id', async ({ user, params }) => ({ status: 200, body: view(await load(user, params.id)) }));

  router.add('POST', '/exchanges/:id/approve', async ({ user, params }) => {
    await load(user, params.id);
    if (user.role !== 'staff') throw problems.forbidden('only staff decide exchanges');
    const at = iso(clock.now());
    const x = await exchanges.updateWhere(params.id, { status: 'requested' }, { status: 'approved', decidedBy: user.id, decidedAt: at });
    if (!x) throw problems.conflict('only a requested exchange can be approved');
    await publish('approved', x, at);
    return { status: 200, body: view(x) };
  }, { optionalBody: true });

  router.add('POST', '/exchanges/:id/decline', async ({ user, params, body }) => {
    await load(user, params.id);
    if (user.role !== 'staff') throw problems.forbidden('only staff decide exchanges');
    const errors = [];
    const declineReason = text(errors, '/reason', body.reason, 500);
    done(errors);
    const at = iso(clock.now());
    const x = await exchanges.updateWhere(params.id, { status: 'requested' }, { status: 'declined', decidedBy: user.id, decidedAt: at, declineReason });
    if (!x) throw problems.conflict('only a requested exchange can be declined');
    await publish('declined', x, at);
    return { status: 200, body: view(x) };
  }, { optionalBody: true });

  router.add('POST', '/exchanges/:id/cancel', async ({ user, params }) => {
    const current = await load(user, params.id);
    if (current.customerId !== user.id) throw problems.forbidden('only the customer cancels an exchange');
    const at = iso(clock.now());
    const x = await exchanges.updateWhere(params.id, { status: 'requested' }, { status: 'cancelled' });
    if (!x) throw problems.conflict('only a requested exchange can be cancelled');
    await publish('cancelled', x, at);
    return { status: 200, body: view(x) };
  }, { optionalBody: true });
}

module.exports = { register };
