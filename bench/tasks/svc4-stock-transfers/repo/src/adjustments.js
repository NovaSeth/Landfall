'use strict';
// Stock adjustments: a counted correction of one warehouse's stock (damage, stocktake, goods received from a
// supplier). See docs/adjustments.md.
const crypto = require('node:crypto');
const { fail, page, newestFirst } = require('./http.js');
const { validate, queryWarehouse } = require('./validate.js');
const { canView, warehouseFor, productFor } = require('./access.js');
const { idempotent } = require('./idempotency.js');

const newId = (prefix) => `${prefix}_${crypto.randomBytes(10).toString('hex')}`;

const SCHEMA = {
  warehouse_id: { type: 'warehouse_id', required: true },
  sku: { type: 'sku', required: true },
  delta: { type: 'integer', required: true, non_zero: true, min: -100000, max: 100000 },
  reason: { type: 'text', required: true },
};

function adjustmentRoutes(router) {
  router.on('POST', '/adjustments', (ctx) => idempotent(ctx, async () => {
    const { store, clock, logger, user } = ctx;
    const input = validate(await ctx.body(), SCHEMA);
    if (!input.reason) throw fail.validation([{ field: 'reason', issue: 'required' }]);
    const warehouse = warehouseFor(ctx, input.warehouse_id, { operate: true });
    productFor(ctx, input.sku);

    // The stock changes atomically and never drops below zero.
    const after = await store.changeStock(warehouse.id, input.sku, input.delta);
    if (after === null) throw fail.state('insufficient_stock', 'there is not enough stock for this adjustment');

    const now = new Date(clock.now()).toISOString();
    const adjustment = {
      id: newId('adj'),
      warehouse_id: warehouse.id,
      sku: input.sku,
      delta: input.delta,
      reason: input.reason,
      quantity_after: after,
      created_by: user.id,
      created_at: now,
    };
    const movement = { id: newId('mov'), warehouse_id: warehouse.id, sku: input.sku, delta: input.delta, source: 'adjustment', source_id: adjustment.id, created_at: now };
    try {
      await store.insert('adjustments', adjustment);
      await store.insert('movements', movement);
    } catch (error) {
      // A stock change and its records go together: undo what was done, then fail.
      await store.remove('adjustments', adjustment.id).catch(() => {});
      await store.changeStock(warehouse.id, input.sku, -input.delta).catch(() => {});
      throw error;
    }
    logger.info('stock adjusted', { adjustment_id: adjustment.id, warehouse_id: warehouse.id, sku: input.sku, delta: input.delta, user_id: user.id });
    return [201, adjustment];
  }));

  router.on('GET', '/adjustments', async (ctx) => {
    const details = [];
    const warehouseId = queryWarehouse(ctx.query, details);
    if (details.length) throw fail.validation(details);
    if (warehouseId) warehouseFor(ctx, warehouseId);
    const all = await ctx.store.find('adjustments', warehouseId ? { warehouse_id: warehouseId } : {});
    const visible = all.filter((a) => canView(ctx.user, a.warehouse_id)).sort(newestFirst);
    return [200, page(visible, ctx.query)];
  });

  router.on('GET', '/adjustments/:id', async (ctx) => {
    const adjustment = await ctx.store.get('adjustments', ctx.params.id);
    if (!adjustment || !canView(ctx.user, adjustment.warehouse_id)) throw fail.notFound('adjustment');
    return [200, adjustment];
  });
}

module.exports = { adjustmentRoutes, newId };
