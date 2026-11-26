'use strict';
// Warehouse roles. A user holds at most one role per warehouse: 'viewer' (reads) or 'operator' (reads and changes
// stock). A warehouse the user holds no role in does not exist for them (404).
const { fail } = require('./http.js');

const roleIn = (user, warehouseId) => (Object.prototype.hasOwnProperty.call(user.roles, warehouseId) ? user.roles[warehouseId] : null);
const canView = (user, warehouseId) => roleIn(user, warehouseId) === 'viewer' || roleIn(user, warehouseId) === 'operator';
const canOperate = (user, warehouseId) => roleIn(user, warehouseId) === 'operator';

// The warehouse, checked for the caller: 404 without a role, 403 (logged) when `operate` is asked and the role is
// viewer, 409 warehouse_closed when `operate` is asked and the warehouse is closed.
function warehouseFor(ctx, warehouseId, { operate = false } = {}) {
  const warehouse = ctx.directory.warehouse(warehouseId);
  if (!warehouse || !canView(ctx.user, warehouseId)) throw fail.notFound('warehouse');
  if (operate && !canOperate(ctx.user, warehouseId)) {
    ctx.logger.warn('access denied', { user_id: ctx.user.id, warehouse_id: warehouseId, action: `${ctx.req.method} ${ctx.path}` });
    throw fail.forbidden('changing stock needs the operator role in this warehouse');
  }
  if (operate && warehouse.status !== 'active') throw fail.state('warehouse_closed', 'the warehouse is closed');
  return warehouse;
}

// A SKU from the catalogue, or a validation error on `field`.
function productFor(ctx, sku, field = 'sku') {
  const product = ctx.directory.product(sku);
  if (!product) throw fail.validation([{ field, issue: 'unknown_sku' }]);
  return product;
}

module.exports = { roleIn, canView, canOperate, warehouseFor, productFor };
