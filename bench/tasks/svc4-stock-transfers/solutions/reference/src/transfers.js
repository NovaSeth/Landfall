'use strict';
// Transfers between warehouses. Dispatch takes the stock out of the source at once (in_transit); an operator of the
// destination receives it (the stock arrives there); until then an operator of the source can cancel it (the stock
// goes back). Built like adjustments: strict bodies, warehouse roles, Idempotency-Key, one movement per stock change.
const { fail, page, newestFirst } = require('./http.js');
const { validate, queryChoice, queryWarehouse } = require('./validate.js');
const { canView, warehouseFor, productFor } = require('./access.js');
const { idempotent } = require('./idempotency.js');
const { newId } = require('./adjustments.js');

const STATUSES = ['in_transit', 'received', 'cancelled'];
const SCHEMA = {
  from_warehouse_id: { type: 'warehouse_id', required: true },
  to_warehouse_id: { type: 'warehouse_id', required: true },
  sku: { type: 'sku', required: true },
  // A transfer moves units from the source to the destination: a positive whole number, never 0 or negative (a
  // negative quantity would run the transfer backwards), bounded like adjustments.
  quantity: { type: 'integer', required: true, min: 1, max: 100000 },
  note: { type: 'text', required: false },
};

const visible = (user, t) => canView(user, t.from_warehouse_id) || canView(user, t.to_warehouse_id);

function transferRoutes(router) {
  const nowIso = (ctx) => new Date(ctx.clock.now()).toISOString();
  const movement = (ctx, t, warehouseId, delta) => ({ id: newId('mov'), warehouse_id: warehouseId, sku: t.sku, delta, source: 'transfer', source_id: t.id, created_at: nowIso(ctx) });

  async function load(ctx) {
    const transfer = await ctx.store.get('transfers', ctx.params.id);
    if (!transfer || !visible(ctx.user, transfer)) throw fail.notFound('transfer');
    return transfer;
  }

  router.on('POST', '/transfers', (ctx) => idempotent(ctx, async () => {
    const { store, user, logger } = ctx;
    const input = validate(await ctx.body(), SCHEMA);
    if (input.from_warehouse_id === input.to_warehouse_id) throw fail.validation([{ field: 'to_warehouse_id', issue: 'same_as_from' }]);
    const from = warehouseFor(ctx, input.from_warehouse_id, { operate: true });
    const to = warehouseFor(ctx, input.to_warehouse_id); // a warehouse without a role does not exist for the caller
    if (to.status !== 'active') throw fail.state('warehouse_closed', 'the destination warehouse is closed');
    productFor(ctx, input.sku);

    const left = await store.changeStock(from.id, input.sku, -input.quantity);
    if (left === null) throw fail.state('insufficient_stock', 'there is not enough stock in the source warehouse');
    const transfer = {
      id: newId('trf'),
      from_warehouse_id: from.id,
      to_warehouse_id: to.id,
      sku: input.sku,
      quantity: input.quantity,
      note: input.note || null,
      status: 'in_transit',
      created_by: user.id,
      created_at: nowIso(ctx),
      received_by: null,
      received_at: null,
      cancelled_by: null,
      cancelled_at: null,
    };
    try {
      await store.insert('transfers', transfer);
      await store.insert('movements', movement(ctx, transfer, from.id, -input.quantity));
    } catch (error) {
      await store.remove('transfers', transfer.id).catch(() => {});
      await store.changeStock(from.id, input.sku, input.quantity).catch(() => {});
      throw error;
    }
    logger.info('transfer dispatched', { transfer_id: transfer.id, from_warehouse_id: from.id, to_warehouse_id: to.id, sku: transfer.sku, quantity: transfer.quantity, user_id: user.id });
    return [201, transfer];
  }));

  // Moves a transfer out of in_transit with compare-and-set, applies the stock change and its movement, and puts the
  // status back if that fails, so that a transfer is received or cancelled exactly once.
  async function finish(ctx, transfer, status, changes, warehouseId, delta) {
    const { store } = ctx;
    if (transfer.status !== 'in_transit') throw fail.state('invalid_state', `the transfer is ${transfer.status}`);
    const done = await store.update('transfers', transfer.id, { status, ...changes }, { expect: { status: 'in_transit' } });
    if (!done) throw fail.state('invalid_state', 'the transfer changed in the meantime');
    let credited = false;
    try {
      if ((await store.changeStock(warehouseId, transfer.sku, delta)) === null) throw new Error('stock change refused');
      credited = true;
      await store.insert('movements', movement(ctx, transfer, warehouseId, delta));
    } catch (error) {
      if (credited) await store.changeStock(warehouseId, transfer.sku, -delta).catch(() => {});
      const reset = Object.fromEntries(Object.keys(changes).map((k) => [k, null]));
      await store.update('transfers', transfer.id, { status: 'in_transit', ...reset }, { expect: { status } }).catch(() => {});
      throw error;
    }
    ctx.logger.info(`transfer ${status}`, { transfer_id: transfer.id, warehouse_id: warehouseId, sku: transfer.sku, quantity: transfer.quantity, user_id: ctx.user.id });
    return [200, done];
  }

  router.on('POST', '/transfers/:id/receive', (ctx) => idempotent(ctx, async () => {
    const transfer = await load(ctx);
    warehouseFor(ctx, transfer.to_warehouse_id, { operate: true });
    return finish(ctx, transfer, 'received', { received_by: ctx.user.id, received_at: nowIso(ctx) }, transfer.to_warehouse_id, transfer.quantity);
  }));

  router.on('POST', '/transfers/:id/cancel', (ctx) => idempotent(ctx, async () => {
    const transfer = await load(ctx);
    warehouseFor(ctx, transfer.from_warehouse_id, { operate: true });
    return finish(ctx, transfer, 'cancelled', { cancelled_by: ctx.user.id, cancelled_at: nowIso(ctx) }, transfer.from_warehouse_id, transfer.quantity);
  }));

  router.on('GET', '/transfers', async (ctx) => {
    const details = [];
    const warehouseId = queryWarehouse(ctx.query, details);
    const status = queryChoice(ctx.query, 'status', STATUSES, details);
    if (details.length) throw fail.validation(details);
    if (warehouseId) warehouseFor(ctx, warehouseId);
    const all = await ctx.store.find('transfers', status ? { status } : {});
    const shown = all
      .filter((t) => visible(ctx.user, t))
      .filter((t) => !warehouseId || t.from_warehouse_id === warehouseId || t.to_warehouse_id === warehouseId)
      .sort(newestFirst);
    return [200, page(shown, ctx.query)];
  });

  router.on('GET', '/transfers/:id', async (ctx) => [200, await load(ctx)]);
}

module.exports = { transferRoutes };
