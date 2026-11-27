'use strict';

// The old embedded table layer: synchronous, in-process, with error-first callbacks bolted on for the legacy style.
// Rows are plain objects; `insert` hands out an autoincrement `id` when the table has none set.
function createLegacyDb() {
  const tables = new Map();
  const seq = new Map();
  const rows = (name) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name);
  };
  const matches = (row, where) => Object.entries(where).every(([k, v]) => row[k] === v);
  const clone = (row) => (row ? { ...row } : null);

  return {
    insert(table, row, cb) {
      const copy = { ...row };
      if (copy.id === undefined) {
        const n = (seq.get(table) ?? 0) + 1;
        seq.set(table, n);
        copy.id = n;
      }
      rows(table).push(copy);
      cb(null, clone(copy));
    },
    get(table, where, cb) {
      cb(null, clone(rows(table).find((row) => matches(row, where))));
    },
    all(table, where, cb) {
      cb(null, rows(table).filter((row) => matches(row, where)).map(clone));
    },
    update(table, where, changes, cb) {
      let n = 0;
      for (const row of rows(table)) {
        if (matches(row, where)) {
          Object.assign(row, changes);
          n += 1;
        }
      }
      cb(null, n);
    },
  };
}

module.exports = { createLegacyDb };
