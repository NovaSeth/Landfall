'use strict';

// The item store, with the interface of the database client used in production: every method is asynchronous and
// returns copies.
function createStore(items = []) {
  const byId = new Map(items.map((item) => [item.id, structuredClone(item)]));
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  let last = Math.max(0, ...items.map((item) => Number(String(item.id).slice(3)) || 0));

  return {
    // Every item.
    async all() {
      await roundTrip();
      return [...byId.values()].map(copy);
    },
    async get(id) {
      await roundTrip();
      return copy(byId.get(id));
    },
    // Stores a new item and gives it the next id. Resolves to the stored item.
    async insert(fields) {
      await roundTrip();
      last += 1;
      const item = { id: `LP-${String(last).padStart(6, '0')}`, ...copy(fields) };
      byId.set(item.id, item);
      return copy(item);
    },
    // Sets the given fields. Resolves to the updated item, or null when there is none.
    async update(id, changes) {
      await roundTrip();
      const item = byId.get(id);
      if (!item) return null;
      Object.assign(item, copy(changes), { id });
      return copy(item);
    },
  };
}

module.exports = { createStore };
