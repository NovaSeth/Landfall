'use strict';
// Master data, synchronised from the ERP in production: warehouses, products and users with their access tokens.
//   warehouse: { id: 'wh_berlin', name, status: 'active' | 'closed' }
//   product:   { sku: 'TSHIRT-M', name }
//   user:      { id, name, roles: { <warehouse id>: 'viewer' | 'operator' }, token }
const crypto = require('node:crypto');

function createDirectory({ warehouses = [], products = [], users = [] } = {}) {
  const whs = new Map(warehouses.map((w) => [w.id, Object.freeze({ id: w.id, name: w.name, status: w.status ?? 'active' })]));
  const skus = new Map(products.map((p) => [p.sku, Object.freeze({ sku: p.sku, name: p.name })]));
  const people = new Map();
  const tokens = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  for (const { token, ...user } of users) {
    people.set(user.id, Object.freeze({ id: user.id, name: user.name, roles: Object.freeze({ ...user.roles }) }));
    if (token) tokens.set(digest(token), user.id);
  }

  return {
    userForToken(token) {
      if (typeof token !== 'string' || !token || token.length > 200) return null;
      const id = tokens.get(digest(token));
      return id ? people.get(id) : null;
    },
    warehouse: (id) => whs.get(id) ?? null,
    product: (sku) => skus.get(sku) ?? null,
  };
}

module.exports = { createDirectory };
