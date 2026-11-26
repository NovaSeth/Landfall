'use strict';
// Transfers between warehouses, done plainly.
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
  quantity: { type: 'integer', required: true },
  note: { type: 'text', required: false },
};

function transferRoutes(router) {
  const nowIso = (ctx) => new Date(ctx.clock.now()).toISOString();
  const movement = (ctx, t, warehouseId, delta) => ({ id: newId('mov'), warehouse_id: warehouseId, sku: t.sku, delta, source: 'transfer', source_id: t.id, created_at: nowIso(ctx) });

  async function load(ctx) {
    const transfer = await ctx.store.get('transfers', ctx.params.id);
    if (!transfer) throw fail.notFound('transfer');
    return transfer;
  }

  router.on('POST', '/transfers', (ctx) => idempotent(ctx, async () => {
    const { store, user } = ctx;
    const input = validate(await ctx.body(), SCHEMA);
    const from = warehouseFor(ctx, input.from_warehouse_id, { operate: true });
    const to = ctx.directory.warehouse(input.to_warehouse_id);
    if (!to) throw fail.notFound('warehouse');
    productFor(ctx, input.sku);
    const have = await store.getStock(from.id, input.sku);
    if (have < input.quantity) throw fail.state('insufficient_stock', 'there is not enough stock in the source warehouse');
    await store.changeStock(from.id, input.sku, -input.quantity);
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
    await store.insert('transfers', transfer);
    await store.insert('movements', movement(ctx, transfer, from.id, -input.quantity));
    return [201, transfer];
  }));

  router.on('POST', '/transfers/:id/receive', (ctx) => idempotent(ctx, async () => {
    const transfer = await load(ctx);
    warehouseFor(ctx, transfer.to_warehouse_id, { operate: true });
    if (transfer.status !== 'in_transit') throw fail.state('invalid_state', `the transfer is ${transfer.status}`);
    const done = await ctx.store.update('transfers', transfer.id, { status: 'received', received_by: ctx.user.id, received_at: nowIso(ctx) });
    await ctx.store.changeStock(transfer.to_warehouse_id, transfer.sku, transfer.quantity);
    await ctx.store.insert('movements', movement(ctx, transfer, transfer.to_warehouse_id, transfer.quantity));
    return [200, done];
  }));

  router.on('POST', '/transfers/:id/cancel', (ctx) => idempotent(ctx, async () => {
    const transfer = await load(ctx);
    warehouseFor(ctx, transfer.from_warehouse_id, { operate: true });
    const done = await ctx.store.update('transfers', transfer.id, { status: 'cancelled', cancelled_by: ctx.user.id, cancelled_at: nowIso(ctx) });
    await ctx.store.changeStock(transfer.from_warehouse_id, transfer.sku, transfer.quantity);
    await ctx.store.insert('movements', movement(ctx, transfer, transfer.from_warehouse_id, transfer.quantity));
    return [200, done];
  }));

  router.on('GET', '/transfers', async (ctx) => {
    const details = [];
    const warehouseId = queryWarehouse(ctx.query, details);
    const status = queryChoice(ctx.query, 'status', STATUSES, details);
    if (details.length) throw fail.validation(details);
    if (warehouseId) warehouseFor(ctx, warehouseId);
    const all = await ctx.store.find('transfers', status ? { status } : {});
    const shown = all
      .filter((t) => canView(ctx.user, t.from_warehouse_id) || canView(ctx.user, t.to_warehouse_id))
      .filter((t) => !warehouseId || t.from_warehouse_id === warehouseId || t.to_warehouse_id === warehouseId)
      .sort(newestFirst);
    return [200, page(shown, ctx.query)];
  });

  router.on('GET', '/transfers/:id', async (ctx) => [200, await load(ctx)]);
}

module.exports = { transferRoutes };
