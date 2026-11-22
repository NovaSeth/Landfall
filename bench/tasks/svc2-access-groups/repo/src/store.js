'use strict';

// In-memory record store with the interface of the database client used in production. Records live in named
// collections and are identified by their `id` field. Every method is asynchronous and returns copies, so a record
// read from the store is a snapshot, not a live object.
function createStore() {
  const collections = new Map(); // name -> Map(id -> record)
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };

  return {
    // Adds a record (it must have a string `id`). Resolves to true, or to false when the collection already holds
    // a record with this id (ids are unique per collection).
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

    // Sets the given fields (the id never changes). Resolves to the updated record, or null when there is none.
    async update(collection, id, changes) {
      await roundTrip();
      const record = table(collection).get(id);
      if (!record) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },

    // The records whose fields equal every value in `where` (strict equality), in the order they were inserted.
    async list(collection, where = {}) {
      await roundTrip();
      const fields = Object.entries(where);
      return [...table(collection).values()].filter((record) => fields.every(([key, value]) => record[key] === value)).map(copy);
    },
  };
}

module.exports = { createStore };
