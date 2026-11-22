'use strict';

// In-memory issue store with the interface of the database client used in production: every method is
// asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const issues = new Map();
  const meta = new Map();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // The issue record with this id, or null.
    async get(id) {
      await roundTrip();
      return copy(issues.get(id));
    },

    // Stores the record under issue.id, replacing any record with the same id.
    async put(issue) {
      await roundTrip();
      issues.set(issue.id, copy(issue));
    },

    // Every issue record, in no particular order.
    async list() {
      await roundTrip();
      return [...issues.values()].map(copy);
    },

    // The value stored under this name, or null.
    async getMeta(name) {
      await roundTrip();
      return copy(meta.get(name));
    },

    // Stores a JSON value under a name.
    async setMeta(name, value) {
      await roundTrip();
      meta.set(name, copy(value));
    },
  };
}

module.exports = { createStore };
