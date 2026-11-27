'use strict';
// In-memory stand-in for the shop database client: asynchronous, returns copies.
//
//   const t = db.table('exchanges');
//   await t.insert(row)                              // row.id must be new
//   await t.get(id)                                  // the row or null
//   await t.select((row) => row.orderId === 'o-1')   // matching rows, any order
//   await t.update(id, changes)                      // the updated row or null
//   await t.updateWhere(id, { status: 'requested' }, changes)
//                                                    // only when every given field matches; the updated row or null
//   await db.lock(key, async () => { ... })          // runs the function while holding a named lock: calls with the
//                                                    // same key run one after the other (a row lock in production)
function createDb() {
  const tables = new Map();
  const locks = new Map();
  const copy = (row) => (row ? structuredClone(row) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  function createTable() {
    const rows = new Map();
    return {
      async insert(row) {
        await roundTrip();
        if (!row || typeof row.id !== 'string') throw new Error('a row needs a string id');
        if (rows.has(row.id)) throw new Error(`duplicate id ${row.id}`);
        rows.set(row.id, copy(row));
        return copy(row);
      },
      async get(id) {
        await roundTrip();
        return copy(rows.get(id));
      },
      async select(predicate = () => true) {
        await roundTrip();
        return [...rows.values()].filter((row) => predicate(copy(row))).map(copy);
      },
      async update(id, changes) {
        await roundTrip();
        const row = rows.get(id);
        if (!row) return null;
        Object.assign(row, copy(changes), { id });
        return copy(row);
      },
      async updateWhere(id, match, changes) {
        await roundTrip();
        const row = rows.get(id);
        if (!row || !Object.entries(match).every(([k, v]) => row[k] === v)) return null;
        Object.assign(row, copy(changes), { id });
        return copy(row);
      },
    };
  }

  return {
    table(name) {
      if (!tables.has(name)) tables.set(name, createTable());
      return tables.get(name);
    },
    async lock(key, fn) {
      const previous = locks.get(key) ?? Promise.resolve();
      let release;
      const mine = new Promise((resolve) => { release = resolve; });
      const chain = previous.then(() => mine);
      locks.set(key, chain);
      await previous;
      try {
        return await fn();
      } finally {
        release();
        if (locks.get(key) === chain) locks.delete(key);
      }
    },
  };
}

module.exports = { createDb };
