'use strict';
const crypto = require('node:crypto');

// In-memory document store. A store holds named collections of plain JSON records, each with a string `id`.
// Every method hands out copies, so a record changes only through update(). Several server instances can share
// one store. dump() returns a copy of everything, for tests and debugging.
function createStore() {
  const collections = new Map();
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const copy = (value) => structuredClone(value);

  return {
    // Stores a copy of the record and returns it. The id is the record's own `id` or a new random one.
    insert(collection, record) {
      const rows = table(collection);
      const id = record.id === undefined ? crypto.randomUUID() : String(record.id);
      if (rows.has(id)) throw new Error(`${collection}: a record with id ${id} already exists`);
      const stored = copy({ ...record, id });
      rows.set(id, stored);
      return copy(stored);
    },

    // The record with this id, or null.
    get(collection, id) {
      const row = table(collection).get(String(id));
      return row ? copy(row) : null;
    },

    // Merges `changes` into the record (the id never changes) and returns the result, or null when there is none.
    update(collection, id, changes) {
      const rows = table(collection);
      const row = rows.get(String(id));
      if (!row) return null;
      const next = copy({ ...row, ...changes, id: row.id });
      rows.set(row.id, next);
      return copy(next);
    },

    // Deletes the record; true when there was one.
    remove(collection, id) {
      return table(collection).delete(String(id));
    },

    // Every record for which predicate(record) is true, in insertion order.
    find(collection, predicate = () => true) {
      return [...table(collection).values()].filter((row) => predicate(row)).map(copy);
    },

    // The first record for which predicate(record) is true, or null.
    findOne(collection, predicate) {
      for (const row of table(collection).values()) if (predicate(row)) return copy(row);
      return null;
    },

    // A copy of all data: { [collection]: [records] }.
    dump() {
      return Object.fromEntries([...collections].map(([name, rows]) => [name, [...rows.values()].map(copy)]));
    },
  };
}

module.exports = { createStore };
