'use strict';
// In-memory store with the interface of the production database client: asynchronous, works on copies.
// Records live in named collections keyed by `id`; stock levels are kept per (warehouse, sku).

function createStore() {
  const collections = new Map();
  const stock = new Map(); // `${warehouseId} ${sku}` -> quantity
  const copy = (value) => (value === null || value === undefined ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const matches = (doc, expect) => Object.entries(expect ?? {}).every(([field, value]) => doc[field] === value);

  return {
    // Adds a record. Resolves to true, or to false when the collection already has a record with this id.
    async insert(collection, doc) {
      await roundTrip();
      const docs = table(collection);
      if (docs.has(doc.id)) return false;
      docs.set(doc.id, copy(doc));
      return true;
    },

    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // Every record whose fields equal those in `filter`, in insertion order.
    async find(collection, filter = {}) {
      await roundTrip();
      return [...table(collection).values()].filter((doc) => matches(doc, filter)).map(copy);
    },

    // Sets `changes` in one step; with `expect`, only if the record still has those values (compare-and-set).
    // Resolves to the updated record, or null when there is none or `expect` did not match.
    async update(collection, id, changes, { expect } = {}) {
      await roundTrip();
      const doc = table(collection).get(id);
      if (!doc || !matches(doc, expect)) return null;
      Object.assign(doc, copy(changes), { id });
      return copy(doc);
    },

    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },

    // The quantity of a SKU in a warehouse (0 when it was never stocked there).
    async getStock(warehouseId, sku) {
      await roundTrip();
      return stock.get(`${warehouseId} ${sku}`) ?? 0;
    },

    // Adds `delta` (negative to take stock out) in one atomic step. Resolves to the new quantity, or to null, changing
    // nothing, when the quantity would drop below zero.
    async changeStock(warehouseId, sku, delta) {
      await roundTrip();
      if (!Number.isSafeInteger(delta)) throw new TypeError('delta must be a safe integer');
      const key = `${warehouseId} ${sku}`;
      const next = (stock.get(key) ?? 0) + delta;
      if (next < 0) return null;
      stock.set(key, next);
      return next;
    },

    // Every SKU with its quantity in one warehouse, by SKU.
    async listStock(warehouseId) {
      await roundTrip();
      return [...stock.entries()]
        .filter(([key]) => key.startsWith(`${warehouseId} `))
        .map(([key, quantity]) => ({ sku: key.slice(warehouseId.length + 1), quantity }))
        .sort((a, b) => (a.sku < b.sku ? -1 : 1));
    },
  };
}

module.exports = { createStore };
