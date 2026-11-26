'use strict';
// LEGACY. The old preferences table (one row per user and namespace) behind a callback interface, as the old SQL
// client exposed it. Kept until the switch to src/file-store.js.
function createPrefsTable() {
  const rows = new Map(); // JSON.stringify([user, namespace]) -> { user, namespace, version, updatedAt, data }
  const keyOf = (user, namespace) => JSON.stringify([user, namespace]);
  const copy = (row) => (row ? JSON.parse(JSON.stringify(row)) : null);

  return {
    select(user, namespace, cb) {
      cb(null, copy(rows.get(keyOf(user, namespace))));
    },
    selectAll(user, cb) {
      cb(null, [...rows.values()].filter((row) => row.user === user).map(copy));
    },
    upsert(row, cb) {
      rows.set(keyOf(row.user, row.namespace), copy(row));
      cb(null);
    },
    remove(user, namespace, cb) {
      cb(null, rows.delete(keyOf(user, namespace)));
    },
  };
}

module.exports = { createPrefsTable };
