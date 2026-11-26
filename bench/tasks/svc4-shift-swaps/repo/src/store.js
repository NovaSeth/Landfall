'use strict';
// In-memory document store with the interface of the database client used in production: every method is
// asynchronous and works on copies, so a document read from the store is a snapshot, not a live object.
// Documents live in named collections and are keyed by their `id`.

function createStore() {
  const collections = new Map(); // name -> Map(id -> document)
  const copy = (value) => (value === null || value === undefined ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const matches = (doc, expect) => Object.entries(expect ?? {}).every(([field, value]) => doc[field] === value);

  return {
    // Adds a document. Rejects when the collection already has a document with this id.
    async insert(collection, doc) {
      await roundTrip();
      const docs = table(collection);
      if (docs.has(doc.id)) throw new Error(`duplicate id ${doc.id} in ${collection}`);
      docs.set(doc.id, copy(doc));
      return copy(doc);
    },

    // The document with this id, or null.
    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // Every document whose fields equal the ones in `filter` (all documents for an empty filter), in insertion order.
    async find(collection, filter = {}) {
      await roundTrip();
      return [...table(collection).values()].filter((doc) => matches(doc, filter)).map(copy);
    },

    // Sets the fields in `changes` in one step. With `expect`, the update only happens when the stored document
    // still has those field values at that moment (compare-and-set). Resolves to the updated document, or null when
    // there is no such document or `expect` did not match.
    async update(collection, id, changes, { expect } = {}) {
      await roundTrip();
      const doc = table(collection).get(id);
      if (!doc || !matches(doc, expect)) return null;
      Object.assign(doc, copy(changes), { id });
      return copy(doc);
    },

    // Several updates as one: ops is [{ collection, id, changes, expect }]. Either every document exists and matches
    // its `expect` and all of them are updated, or nothing changes. Resolves to the updated documents, or null.
    async batch(ops) {
      await roundTrip();
      const docs = ops.map((op) => table(op.collection).get(op.id));
      if (docs.some((doc, i) => !doc || !matches(doc, ops[i].expect))) return null;
      ops.forEach((op, i) => Object.assign(docs[i], copy(op.changes), { id: op.id }));
      return docs.map(copy);
    },
  };
}

module.exports = { createStore };
