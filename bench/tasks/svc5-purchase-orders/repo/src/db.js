'use strict';
// In-memory database with the interface of the document-store client used in production: every method is
// asynchronous and returns copies, so a document read from it is a snapshot, not a live object.
//
//   const col = db.collection('requisitions');
//   await col.insert(doc)                         // doc.id must be new; resolves to a copy
//   await col.get(id)                             // the document or null
//   await col.find((doc) => doc.orgId === 'x')    // every matching document (copies), in no particular order
//   await col.update(id, changes)                 // sets fields; the updated document or null
//   await col.transition(id, ['draft'], changes)  // atomically: only when doc.status is one of the listed
//                                                 // statuses, sets the changes; the updated document or null
function createDb() {
  const collections = new Map();
  const copy = (doc) => (doc ? structuredClone(doc) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  function createCollection() {
    const docs = new Map();
    return {
      async insert(doc) {
        await roundTrip();
        if (!doc || typeof doc.id !== 'string') throw new Error('a document needs a string id');
        if (docs.has(doc.id)) throw new Error(`duplicate id ${doc.id}`);
        docs.set(doc.id, copy(doc));
        return copy(doc);
      },
      async get(id) {
        await roundTrip();
        return copy(docs.get(id));
      },
      async find(predicate = () => true) {
        await roundTrip();
        return [...docs.values()].filter((doc) => predicate(copy(doc))).map(copy);
      },
      async update(id, changes) {
        await roundTrip();
        const doc = docs.get(id);
        if (!doc) return null;
        Object.assign(doc, copy(changes), { id });
        return copy(doc);
      },
      async transition(id, fromStatuses, changes) {
        await roundTrip();
        const doc = docs.get(id);
        if (!doc || !fromStatuses.includes(doc.status)) return null;
        Object.assign(doc, copy(changes), { id });
        return copy(doc);
      },
    };
  }

  return {
    collection(name) {
      if (!collections.has(name)) collections.set(name, createCollection());
      return collections.get(name);
    },
  };
}

module.exports = { createDb };
