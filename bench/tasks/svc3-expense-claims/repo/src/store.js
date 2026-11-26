'use strict';

// In-memory record store with the interface of the database client used in production: every method is asynchronous
// (one round trip) and returns copies. Every record has an `id` and a `version` that starts at 1 and goes up by one
// with every update.
function createStore() {
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  const copy = (r) => (r == null ? null : structuredClone(r));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record (version 1). Resolves to the stored copy, or null when the id is taken.
    async insert(name, record) {
      await roundTrip();
      const rows = table(name);
      if (rows.has(record.id)) return null;
      const stored = { ...copy(record), version: 1 };
      rows.set(record.id, stored);
      return copy(stored);
    },

    async get(name, id) {
      await roundTrip();
      return copy(table(name).get(id));
    },

    // Records whose fields equal every given value, in insertion order.
    async list(name, where = {}) {
      await roundTrip();
      const pairs = Object.entries(where);
      return [...table(name).values()].filter((r) => pairs.every(([k, v]) => r[k] === v)).map(copy);
    },

    // Sets the given fields and bumps the version. With { ifVersion }, the update happens only when the stored record
    // still has that version (compare-and-set, like UPDATE ... WHERE version = ?). Resolves to the updated record, or
    // null when there is no such record or its version has moved on.
    async update(name, id, changes, { ifVersion } = {}) {
      await roundTrip();
      const row = table(name).get(id);
      if (!row) return null;
      if (ifVersion !== undefined && row.version !== ifVersion) return null;
      Object.assign(row, copy(changes), { id, version: row.version + 1 });
      return copy(row);
    },
  };
}

module.exports = { createStore };
