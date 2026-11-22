'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object. Data is kept in named
// collections; every record has a unique string id.
function createStore() {
  const collections = new Map(); // name -> Map(id -> record)
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };

  const methods = {
    // Adds a record. Resolves to true, or to false when the collection has a record with this id.
    async insert(collection, record) {
      await roundTrip();
      const rows = table(collection);
      if (typeof record?.id !== 'string' || rows.has(record.id)) return false;
      rows.set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // The records whose fields equal every field of `where`, in insertion order.
    async find(collection, where = {}) {
      await roundTrip();
      const entries = Object.entries(where);
      return [...table(collection).values()].filter((row) => entries.every(([key, value]) => row[key] === value)).map(copy);
    },

    // Sets the given fields (never id). Resolves to the updated record, or null when there is none.
    async update(collection, id, changes) {
      await roundTrip();
      const row = table(collection).get(id);
      if (!row) return null;
      Object.assign(row, copy(changes), { id });
      return copy(row);
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },
  };

  let queue = Promise.resolve();
  return {
    ...methods,
    // Runs fn(tx) with tx having the methods above. Transactions run one at a time: the next one starts when fn has
    // settled. Resolves or rejects with fn's outcome.
    transaction(fn) {
      const run = queue.then(() => fn(methods));
      queue = run.then(() => {}, () => {});
      return run;
    },
  };
}

module.exports = { createStore };
