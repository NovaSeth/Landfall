'use strict';

// In-memory store with the interface of the database client used in production: every method is one asynchronous
// round trip and returns copies. Records are identified by `id` within a collection.
function createStore() {
  const collections = new Map();
  const of = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (r) => (r == null ? null : structuredClone(r));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record; resolves to false when the id is taken.
    async insert(name, record) {
      await roundTrip();
      if (of(name).has(record.id)) return false;
      of(name).set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(name, id) {
      await roundTrip();
      return copy(of(name).get(id));
    },

    // The records with these ids, in one round trip, as a Map from id to record (missing ids are left out).
    async getMany(name, ids) {
      await roundTrip();
      const out = new Map();
      for (const id of ids) {
        const record = of(name).get(id);
        if (record) out.set(id, copy(record));
      }
      return out;
    },

    // Records whose fields equal every given value, in insertion order.
    async list(name, where = {}) {
      await roundTrip();
      const pairs = Object.entries(where);
      return [...of(name).values()].filter((r) => pairs.every(([k, v]) => r[k] === v)).map(copy);
    },

    // Sets fields; resolves to the updated record or null.
    async update(name, id, changes) {
      await roundTrip();
      const record = of(name).get(id);
      if (!record) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },
  };
}

module.exports = { createStore };
