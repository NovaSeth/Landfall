'use strict';

// In-memory document store with the interface of the database client used in production: every method is
// asynchronous (one round trip each) and returns copies, so a document read from the store is a snapshot, not a live
// object. Documents live in named collections and have an `id`. See docs/store.md.
function createStore() {
  const collections = new Map(); // name -> Map(id -> doc)
  const counters = new Map(); // name -> last id handed out
  const copy = (doc) => (doc ? structuredClone(doc) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const matches = (doc, where) => Object.entries(where).every(([key, value]) => Object.is(doc[key], value) || doc[key] === value);

  return {
    // The document with this id, or null.
    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // Every document whose fields equal all fields of `where`, in insertion order.
    async find(collection, where = {}) {
      await roundTrip();
      return [...table(collection).values()].filter((doc) => matches(doc, where)).map(copy);
    },

    // Adds a document (it must have an `id`). Resolves to true, or to false when a document with this id exists.
    async insert(collection, doc) {
      await roundTrip();
      const docs = table(collection);
      if (doc == null || doc.id === undefined) throw new TypeError('insert: the document needs an id');
      if (docs.has(doc.id)) return false;
      docs.set(doc.id, copy(doc));
      return true;
    },

    // Sets the given fields. Resolves to the updated document, or null when there is none with this id. With
    // `expect`, the update happens only if every field of `expect` equals the stored value at that moment; when one
    // differs nothing changes and it resolves to false (a compare-and-set in one step).
    async update(collection, id, changes, { expect } = {}) {
      await roundTrip();
      const doc = table(collection).get(id);
      if (!doc) return null;
      if (expect && !matches(doc, expect)) return false;
      Object.assign(doc, copy(changes), { id });
      return copy(doc);
    },

    // Resolves to true when a document was removed, false when there was none.
    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },

    // The next integer of a per-collection sequence: 1, 2, 3, ... Each call gets a different number.
    async nextId(collection) {
      const n = (counters.get(collection) ?? 0) + 1;
      counters.set(collection, n);
      await roundTrip();
      return n;
    },
  };
}

module.exports = { createStore };
