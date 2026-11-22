'use strict';
const { isDeepStrictEqual } = require('node:util');

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object. Records live in named
// collections; each record has a string `id`, unique within its collection.
function createStore() {
  const collections = new Map();
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (record) => (record ? structuredClone(record) : null);
  const matches = (record, where) => Object.entries(where).every(([field, value]) => isDeepStrictEqual(record[field], value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record. Resolves to true, or to false when the collection already has a record with this id.
    async insert(collection, record) {
      await roundTrip();
      const rows = table(collection);
      if (rows.has(record.id)) return false;
      rows.set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // Every record whose fields equal those given in `where` ({} gives all records), in insertion order.
    async find(collection, where = {}) {
      await roundTrip();
      return [...table(collection).values()].filter((record) => matches(record, where)).map(copy);
    },

    // Sets the given fields and resolves to the updated record, or to null when there is no record with this id.
    // With `where`, the update happens only when every field named in `where` has that value at this moment (as in
    // SQL: UPDATE ... SET ... WHERE id = ? AND field = ?); otherwise nothing changes and it resolves to null.
    async update(collection, id, changes, where) {
      await roundTrip();
      const record = table(collection).get(id);
      if (!record || (where && !matches(record, where))) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },
  };
}

module.exports = { createStore };
