'use strict';

// In-memory data store with the interface of the database client used in production: records live in named tables,
// every method is asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a record. Resolves to true, or to false when the table holds a record with this id (ids are unique).
    async insert(name, record) {
      await roundTrip();
      if (!record || typeof record.id !== 'string') throw new TypeError('a record needs a string id');
      const rows = table(name);
      if (rows.has(record.id)) return false;
      rows.set(record.id, copy(record));
      return true;
    },

    // The record with this id, or null.
    async get(name, id) {
      await roundTrip();
      return copy(table(name).get(id));
    },

    // Sets the given fields. Resolves to the updated record, or null when there is no record with this id.
    async update(name, id, changes) {
      await roundTrip();
      const record = table(name).get(id);
      if (!record) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(name, id) {
      await roundTrip();
      return table(name).delete(id);
    },

    // The records whose fields equal every field of query ({} gives all), in insertion order.
    async find(name, query = {}) {
      await roundTrip();
      const wanted = Object.entries(query);
      return [...table(name).values()].filter((record) => wanted.every(([key, value]) => record[key] === value)).map(copy);
    },
  };
}

module.exports = { createStore };
