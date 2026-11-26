'use strict';
// In-memory document store with the interface of the database client used in production. Every method is
// asynchronous (a network round trip in production) and works on copies: a document read from the store is a
// snapshot, and changing it changes nothing in the store. Each single call is atomic; nothing spans two calls.
//
//   const db = createDb();
//   const invoices = db.collection('invoices');
//
// Filters match documents field by field. A plain value matches by equality; an object with operator keys
// matches by the operators: $eq, $ne, $gt, $gte, $lt, $lte, $in, $nin, $exists. Dotted names reach into nested
// objects ('totals.gross'). An empty filter {} matches every document.
//
// Updates use $set (fields to set), $inc (numbers to add) and $unset (fields to remove).

class DuplicateKeyError extends Error {
  constructor(id) {
    super(`duplicate key: ${id}`);
    this.code = 'E_DUPLICATE';
  }
}

const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v);

function read(doc, path) {
  let value = doc;
  for (const part of path.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

function write(doc, path, value) {
  const parts = path.split('.');
  let target = doc;
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(target[part])) target[part] = {};
    target = target[part];
  }
  if (value === undefined) delete target[parts.at(-1)];
  else target[parts.at(-1)] = value;
}

const same = (a, b) => (a !== null && typeof a === 'object') || (b !== null && typeof b === 'object')
  ? JSON.stringify(a) === JSON.stringify(b)
  : a === b;

function matchesOperators(value, ops) {
  for (const [op, arg] of Object.entries(ops)) {
    switch (op) {
      case '$eq': if (!same(value, arg)) return false; break;
      case '$ne': if (same(value, arg)) return false; break;
      case '$gt': if (!(value !== undefined && value > arg)) return false; break;
      case '$gte': if (!(value !== undefined && value >= arg)) return false; break;
      case '$lt': if (!(value !== undefined && value < arg)) return false; break;
      case '$lte': if (!(value !== undefined && value <= arg)) return false; break;
      case '$in': if (!Array.isArray(arg) || !arg.some((x) => same(value, x))) return false; break;
      case '$nin': if (!Array.isArray(arg) || arg.some((x) => same(value, x))) return false; break;
      case '$exists': if ((value !== undefined) !== Boolean(arg)) return false; break;
      default: throw new Error(`unknown operator ${op}`);
    }
  }
  return true;
}

function matches(doc, filter = {}) {
  for (const [path, condition] of Object.entries(filter)) {
    const value = read(doc, path);
    const isOps = isPlainObject(condition) && Object.keys(condition).length > 0 && Object.keys(condition).every((k) => k.startsWith('$'));
    if (isOps ? !matchesOperators(value, condition) : !same(value, condition)) return false;
  }
  return true;
}

function applyUpdate(doc, update) {
  for (const [path, value] of Object.entries(update.$set ?? {})) {
    if (path === '_id') continue;
    write(doc, path, copy(value) ?? value);
  }
  for (const [path, by] of Object.entries(update.$inc ?? {})) write(doc, path, (Number(read(doc, path)) || 0) + by);
  for (const path of Object.keys(update.$unset ?? {})) if (path !== '_id') write(doc, path, undefined);
}

// sort: { field: 1 | -1, ... } in priority order.
function compareBy(sort) {
  const keys = Object.entries(sort ?? {});
  return (a, b) => {
    for (const [path, dir] of keys) {
      const x = read(a, path);
      const y = read(b, path);
      if (x === y) continue;
      if (x === undefined) return -dir;
      if (y === undefined) return dir;
      return (x < y ? -1 : 1) * dir;
    }
    return 0;
  };
}

function createCollection(name, docs, faults) {
  const nextId = () => `${name}-${Math.random().toString(36).slice(2, 10)}${docs.size}`;
  const call = async (method, run) => {
    await roundTrip();
    const fault = faults.get(`${name}.${method}`) ?? faults.get(`*.${method}`) ?? faults.get('*');
    if (fault) throw fault();
    return run();
  };
  const ordered = () => [...docs.values()]; // insertion order, no other guarantee

  return {
    // Inserts a document and resolves to its _id (generated when the document has none). Rejects with a
    // DuplicateKeyError (code 'E_DUPLICATE') when a document with that _id exists.
    insertOne: (doc) => call('insertOne', () => {
      const stored = copy(doc);
      if (stored._id === undefined) stored._id = nextId();
      if (docs.has(stored._id)) throw new DuplicateKeyError(stored._id);
      docs.set(stored._id, stored);
      return stored._id;
    }),

    // The first matching document (insertion order) or null.
    findOne: (filter) => call('findOne', () => copy(ordered().find((d) => matches(d, filter)))),

    // Matching documents. options: { sort, skip, limit }. Without sort the order is insertion order.
    find: (filter, options = {}) => call('find', () => {
      let list = ordered().filter((d) => matches(d, filter));
      if (options.sort) list = list.sort(compareBy(options.sort));
      if (options.skip) list = list.slice(options.skip);
      if (options.limit) list = list.slice(0, options.limit);
      return list.map(copy);
    }),

    count: (filter) => call('count', () => ordered().filter((d) => matches(d, filter)).length),

    // Applies the update to the first matching document. Resolves to the number of documents changed (0 or 1).
    updateOne: (filter, update) => call('updateOne', () => {
      const doc = ordered().find((d) => matches(d, filter));
      if (!doc) return 0;
      applyUpdate(doc, update);
      return 1;
    }),

    // Applies the update to the first matching document in one step and resolves to the document after the
    // update, or null when nothing matched. options.upsert: when nothing matches, inserts a document made of the
    // filter's plain values with the update applied, and resolves to it.
    findOneAndUpdate: (filter, update, options = {}) => call('findOneAndUpdate', () => {
      let doc = ordered().find((d) => matches(d, filter));
      if (!doc) {
        if (!options.upsert) return null;
        doc = {};
        for (const [path, value] of Object.entries(filter)) if (!isPlainObject(value)) write(doc, path, copy(value) ?? value);
        if (doc._id === undefined) doc._id = nextId();
        docs.set(doc._id, doc);
      }
      applyUpdate(doc, update);
      return copy(doc);
    }),

    // Removes the first matching document. Resolves to the number removed (0 or 1).
    deleteOne: (filter) => call('deleteOne', () => {
      const doc = ordered().find((d) => matches(d, filter));
      if (!doc) return 0;
      docs.delete(doc._id);
      return 1;
    }),

    deleteMany: (filter) => call('deleteMany', () => {
      let n = 0;
      for (const doc of ordered()) if (matches(doc, filter)) { docs.delete(doc._id); n += 1; }
      return n;
    }),
  };
}

function createDb() {
  const collections = new Map(); // name -> { api, docs }
  const faults = new Map(); // test hook: 'name.method' | '*.method' | '*' -> () => Error
  return {
    collection(name) {
      if (!collections.has(name)) {
        const docs = new Map();
        collections.set(name, { docs, api: createCollection(name, docs, faults) });
      }
      return collections.get(name).api;
    },
    // For tests: make calls fail as a broken connection would. key is 'collection.method', '*.method' or '*'.
    failWith(key, makeError) { faults.set(key, makeError); },
    heal() { faults.clear(); },
    // For tests and migrations: every document of every collection, as copies ({ name: [docs] }).
    dump() {
      return Object.fromEntries([...collections].map(([name, { docs }]) => [name, [...docs.values()].map(copy)]));
    },
  };
}

module.exports = { createDb, DuplicateKeyError };
