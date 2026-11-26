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
    // Adds a record; resolves to false when the id is taken (ids are unique per collection).
    async insert(name, record) {
      await roundTrip();
      if (of(name).has(record.id)) return false;
      of(name).set(record.id, copy(record));
      return true;
    },

    async get(name, id) {
      await roundTrip();
      return copy(of(name).get(id));
    },

    // Records whose fields equal every given value, in insertion order.
    async find(name, where = {}) {
      await roundTrip();
      const pairs = Object.entries(where);
      return [...of(name).values()].filter((r) => pairs.every(([k, v]) => r[k] === v)).map(copy);
    },

    // Sets fields. With `when`, only if the stored record currently has all those field values (a conditional
    // UPDATE ... WHERE). Resolves to the updated record, or null when there is no such record or `when` did not hold.
    async update(name, id, changes, when = {}) {
      await roundTrip();
      const record = of(name).get(id);
      if (!record) return null;
      if (!Object.entries(when).every(([k, v]) => record[k] === v)) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    async remove(name, id) {
      await roundTrip();
      return of(name).delete(id);
    },
  };
}

module.exports = { createStore };
