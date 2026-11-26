'use strict';

// In-memory document store with the interface of the database client used in production: every method is
// asynchronous (one round trip) and returns copies, so a record read from the store is a snapshot, not a live object.
// Records live in named collections and are identified by their `id` field.
function createStore() {
  const collections = new Map();
  const locks = new Map();
  const collection = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (record) => (record == null ? null : structuredClone(record));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record. Resolves to true, or to false when the collection already has a record with this id.
    async insert(name, record) {
      await roundTrip();
      const records = collection(name);
      if (records.has(record.id)) return false;
      records.set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(name, id) {
      await roundTrip();
      return copy(collection(name).get(id));
    },

    // Every record whose fields equal all the given values, in insertion order.
    async find(name, where = {}) {
      await roundTrip();
      const entries = Object.entries(where);
      return [...collection(name).values()].filter((r) => entries.every(([k, v]) => r[k] === v)).map(copy);
    },

    // Sets the given fields. Resolves to the updated record, or null when there is none with this id.
    async update(name, id, changes) {
      await roundTrip();
      const record = collection(name).get(id);
      if (!record) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    // Resolves to true when a record was removed.
    async remove(name, id) {
      await roundTrip();
      return collection(name).delete(id);
    },

    // Runs fn while holding the named lock (like SELECT ... FOR UPDATE on that row): calls with the same key run one at
    // a time, in order. Resolves to what fn resolves to. Do not take the same key again inside fn.
    async withLock(key, fn) {
      const previous = locks.get(key) ?? Promise.resolve();
      let release;
      const mine = new Promise((resolve) => { release = resolve; });
      const tail = previous.then(() => mine);
      locks.set(key, tail);
      await previous;
      try {
        return await fn();
      } finally {
        release();
        if (locks.get(key) === tail) locks.delete(key);
      }
    },
  };
}

module.exports = { createStore };
