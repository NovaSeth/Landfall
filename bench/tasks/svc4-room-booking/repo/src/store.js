'use strict';
// The project's new document store, in memory for development and tests. It has the interface of the database
// client used in production: every call is asynchronous (one round trip each) and returns copies, so a document read
// from the store is a snapshot, not a live object. There are no transactions; the service runs as a single process.
//
//   const bookings = store.collection('bookings');
//   const saved = await bookings.insert({ ... });   // resolves to the stored copy, with a new integer `id`
//   await bookings.get(id);                         // the document, or null
//   await bookings.find({ room_id: 'r1' });         // every document whose fields equal the query's, by id
//   await bookings.update(id, { title: 'x' });      // sets fields; resolves to the updated copy, or null
//   await bookings.remove(id);                      // true when a document was removed
function createStore() {
  const collections = new Map();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  function collection(name) {
    if (!collections.has(name)) collections.set(name, { nextId: 1, docs: new Map() });
    const state = collections.get(name);
    return {
      // Stores a copy of the document under a new id (1, 2, 3, ... per collection; an `id` in the document is
      // replaced) and resolves to the stored copy.
      async insert(doc) {
        await roundTrip();
        const id = state.nextId;
        state.nextId += 1;
        const stored = { ...copy(doc), id };
        state.docs.set(id, stored);
        return copy(stored);
      },

      async get(id) {
        await roundTrip();
        return copy(state.docs.get(id));
      },

      // Every document whose fields are strictly equal to all of the query's fields, ordered by id.
      async find(query = {}) {
        await roundTrip();
        const entries = Object.entries(query);
        return [...state.docs.values()]
          .filter((doc) => entries.every(([key, value]) => doc[key] === value))
          .sort((a, b) => a.id - b.id)
          .map(copy);
      },

      async update(id, changes) {
        await roundTrip();
        const doc = state.docs.get(id);
        if (!doc) return null;
        Object.assign(doc, copy(changes), { id });
        return copy(doc);
      },

      async remove(id) {
        await roundTrip();
        return state.docs.delete(id);
      },
    };
  }

  return { collection };
}

module.exports = { createStore };
