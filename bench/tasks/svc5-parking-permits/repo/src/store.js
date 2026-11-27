'use strict';

// In-memory document store with the interface of the production database client (docs/store.md): asynchronous, one
// round trip per call, copies in and out, and queries in the client's query language.

const OPERATORS = {
  $eq: (value, arg) => equal(value, arg),
  $ne: (value, arg) => !equal(value, arg),
  $gt: (value, arg) => value !== undefined && value !== null && value > arg,
  $gte: (value, arg) => value !== undefined && value !== null && value >= arg,
  $lt: (value, arg) => value !== undefined && value !== null && value < arg,
  $lte: (value, arg) => value !== undefined && value !== null && value <= arg,
  $in: (value, arg) => Array.isArray(arg) && arg.some((x) => equal(value, x)),
  $nin: (value, arg) => Array.isArray(arg) && !arg.some((x) => equal(value, x)),
  $exists: (value, arg) => (value !== undefined) === Boolean(arg),
};

function equal(a, b) {
  if (Array.isArray(a)) return a.some((x) => equal(x, b)) || JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A query is { field: condition, ... }; all conditions must hold. A condition that is a plain object is a set of
// operators ({ $gte: '2026-01-01', $lt: '2027-01-01' }); any other value matches by equality.
function matches(doc, query) {
  for (const [field, condition] of Object.entries(query ?? {})) {
    const value = doc[field];
    if (isPlainObject(condition)) {
      for (const [op, arg] of Object.entries(condition)) {
        const test = OPERATORS[op];
        if (!test) throw new Error(`store: unknown query operator ${op}`);
        if (!test(value, arg)) return false;
      }
    } else if (!equal(value, condition)) {
      return false;
    }
  }
  return true;
}

function createStore() {
  const collections = new Map();
  const counters = new Map();
  const copy = (doc) => (doc ? structuredClone(doc) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };

  return {
    async get(collection, id) {
      await roundTrip();
      return copy(table(collection).get(id));
    },

    // Documents matching `query`, in insertion order. options.sort: { field: 1 | -1, ... }; options.limit: a number.
    async find(collection, query = {}, { sort, limit } = {}) {
      await roundTrip();
      let docs = [...table(collection).values()].filter((doc) => matches(doc, query));
      if (sort) {
        const keys = Object.entries(sort);
        docs.sort((a, b) => {
          for (const [field, dir] of keys) {
            if (a[field] < b[field]) return -dir;
            if (a[field] > b[field]) return dir;
          }
          return 0;
        });
      }
      if (typeof limit === 'number') docs = docs.slice(0, limit);
      return docs.map(copy);
    },

    async findOne(collection, query = {}, options = {}) {
      const [doc] = await this.find(collection, query, { ...options, limit: 1 });
      return doc ?? null;
    },

    async insert(collection, doc) {
      await roundTrip();
      if (doc == null || doc.id === undefined) throw new TypeError('insert: the document needs an id');
      const docs = table(collection);
      if (docs.has(doc.id)) return false;
      docs.set(doc.id, copy(doc));
      return true;
    },

    // Sets fields. Resolves to the updated document, null when there is none, or false when `expect` (a query) does
    // not match the stored document at that moment (compare-and-set in one step).
    async update(collection, id, changes, { expect } = {}) {
      await roundTrip();
      const doc = table(collection).get(id);
      if (!doc) return null;
      if (expect && !matches(doc, expect)) return false;
      Object.assign(doc, copy(changes), { id });
      return copy(doc);
    },

    async remove(collection, id) {
      await roundTrip();
      return table(collection).delete(id);
    },

    async nextId(collection) {
      const n = (counters.get(collection) ?? 0) + 1;
      counters.set(collection, n);
      await roundTrip();
      return n;
    },
  };
}

module.exports = { createStore, matches };
