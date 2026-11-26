'use strict';
// Reading stock levels and the movement ledger. See docs/stock.md.
const { fail, page, newestFirst } = require('./http.js');
const { TYPES } = require('./validate.js');
const { warehouseFor } = require('./access.js');

function stockRoutes(router) {
  router.on('GET', '/warehouses/:id/stock/:sku', async (ctx) => {
    const warehouse = warehouseFor(ctx, ctx.params.id);
    if (!TYPES.sku(ctx.params.sku) || !ctx.directory.product(ctx.params.sku)) throw fail.notFound('product');
    const quantity = await ctx.store.getStock(warehouse.id, ctx.params.sku);
    return [200, { warehouse_id: warehouse.id, sku: ctx.params.sku, quantity }];
  });

  router.on('GET', '/warehouses/:id/movements', async (ctx) => {
    const warehouse = warehouseFor(ctx, ctx.params.id);
    const details = [];
    const skus = ctx.query.getAll('sku');
    if (skus.length > 1) details.push({ field: 'sku', issue: 'repeated' });
    else if (skus.length === 1 && !TYPES.sku(skus[0])) details.push({ field: 'sku', issue: 'must_be_sku' });
    if (details.length) throw fail.validation(details);
    const filter = skus.length ? { warehouse_id: warehouse.id, sku: skus[0] } : { warehouse_id: warehouse.id };
    const movements = (await ctx.store.find('movements', filter)).sort(newestFirst);
    return [200, page(movements, ctx.query)];
  });
}

module.exports = { stockRoutes };
