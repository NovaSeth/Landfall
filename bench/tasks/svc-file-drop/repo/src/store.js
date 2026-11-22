'use strict';

// createMemoryStore() is an in-memory stand-in for the metadata database. Every method is async, like a real
// database client, and records are copied in and out, so callers never share objects with the store.
//   insert(collection, record)      -> the stored record; record.id (a string) is required and unique per collection
//   get(collection, id)             -> the record, or null
//   find(collection, where = {})    -> the records whose fields equal every field of `where`, in insertion order
//   update(collection, id, changes) -> the updated record, or null when there is no such record
//   remove(collection, id)          -> true when a record was removed
function createMemoryStore() {
  const collections = new Map();
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (record) => (record === undefined ? null : structuredClone(record));
  const matches = (record, where) => Object.entries(where).every(([key, value]) => record[key] === value);

  return {
    async insert(collection, record) {
      if (!record || typeof record.id !== 'string' || record.id === '') throw new Error('record.id must be a non-empty string');
      const rows = table(collection);
      if (rows.has(record.id)) throw new Error(`duplicate id in ${collection}: ${record.id}`);
      rows.set(record.id, copy(record));
      return copy(record);
    },

    async get(collection, id) {
      return copy(table(collection).get(id));
    },

    async find(collection, where = {}) {
      return [...table(collection).values()].filter((record) => matches(record, where)).map(copy);
    },

    async update(collection, id, changes) {
      const rows = table(collection);
      if (!rows.has(id)) return null;
      const next = { ...rows.get(id), ...copy(changes), id };
      rows.set(id, next);
      return copy(next);
    },

    async remove(collection, id) {
      return table(collection).delete(id);
    },
  };
}

module.exports = { createMemoryStore };
