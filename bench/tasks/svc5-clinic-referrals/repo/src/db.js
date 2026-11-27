'use strict';
// In-memory stand-in for the clinic database: asynchronous, returns copies.
//
//   const t = db.table('appointments');
//   await t.insert(row)                      // row.id must be new
//   await t.get(id)                          // the row or null
//   await t.where((row) => ...)              // matching rows, any order
//   await t.update(id, changes)              // the updated row or null
//   await t.updateIf(id, (row) => row.status === 'booked', changes)
//                                            // atomically: only when the test passes on the current row;
//                                            // the updated row or null
function createDb() {
  const tables = new Map();
  const copy = (row) => (row ? structuredClone(row) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  function createTable() {
    const rows = new Map();
    return {
      async insert(row) {
        await roundTrip();
        if (!row || typeof row.id !== 'string' || rows.has(row.id)) throw new Error('a row needs a new string id');
        rows.set(row.id, copy(row));
        return copy(row);
      },
      async get(id) {
        await roundTrip();
        return copy(rows.get(id));
      },
      async where(test = () => true) {
        await roundTrip();
        return [...rows.values()].filter((row) => test(copy(row))).map(copy);
      },
      async update(id, changes) {
        await roundTrip();
        const row = rows.get(id);
        if (!row) return null;
        Object.assign(row, copy(changes), { id });
        return copy(row);
      },
      async updateIf(id, test, changes) {
        await roundTrip();
        const row = rows.get(id);
        if (!row || !test(copy(row))) return null;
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
  };
}

module.exports = { createDb };
