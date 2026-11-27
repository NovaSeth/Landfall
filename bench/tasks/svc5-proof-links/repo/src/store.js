'use strict';

// In-memory store with the interface of the database client used in production: records live in named collections,
// every method is asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const collections = new Map();
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record (it must have a unique string `id`). Resolves to true, or to false when the id exists.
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

    // Appends value to the array in record[field] unless it is already there, in one step. Resolves to the updated
    // record, or null when there is no record with this id.
    async addToSet(collection, id, field, value) {
      await roundTrip();
      const record = table(collection).get(id);
      if (!record) return null;
      const list = Array.isArray(record[field]) ? record[field] : [];
      if (!list.includes(value)) list.push(copy(value));
      record[field] = list;
      return copy(record);
    },

    // Every record for which predicate(record) is true, in insertion order.
    async find(collection, predicate = () => true) {
      await roundTrip();
      return [...table(collection).values()].filter((record) => predicate(copy(record))).map(copy);
    },
  };
}

module.exports = { createStore };
