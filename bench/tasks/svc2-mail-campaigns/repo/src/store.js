'use strict';

// In-memory store with the interface of the database client used in production: records live in named tables, every
// method is asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const matches = (record, where) => Object.entries(where ?? {}).every(([key, value]) => record[key] === value);

  return {
    // Adds a record. Resolves to true, or to false when the table already has a record with this id.
    async insert(name, record) {
      await roundTrip();
      const rows = table(name);
      if (typeof record?.id !== 'string' || rows.has(record.id)) return false;
      rows.set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(name, id) {
      await roundTrip();
      return copy(table(name).get(id));
    },

    // Every record whose fields equal all fields of `where`.
    async find(name, where = {}) {
      await roundTrip();
      return [...table(name).values()].filter((record) => matches(record, where)).map(copy);
    },

    // Sets the fields in `changes`. With `expected`, only when every field of `expected` currently has that value.
    // Resolves to the updated record, or null when there is no such record or `expected` does not hold.
    async update(name, id, changes, expected) {
      await roundTrip();
      const record = table(name).get(id);
      if (!record || (expected && !matches(record, expected))) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    // Adds `by` to a numeric field in one step. Resolves to the new value, or null when there is no such record.
    async increment(name, id, field, by = 1) {
      await roundTrip();
      const record = table(name).get(id);
      if (!record) return null;
      record[field] = (Number(record[field]) || 0) + by;
      return record[field];
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(name, id) {
      await roundTrip();
      return table(name).delete(id);
    },
  };
}

module.exports = { createStore };
