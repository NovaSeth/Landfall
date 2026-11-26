'use strict';
// LEGACY. The old in-process booking table with a callback interface. Kept until the switch to src/store.js.
function createLegacyDb() {
  const rows = [];
  let nextId = 1;
  const copy = (row) => (row ? JSON.parse(JSON.stringify(row)) : null);

  return {
    insertBooking(row, cb) {
      const saved = copy(row);
      saved.id = nextId++;
      rows.push(saved);
      cb(null, copy(saved));
    },
    listBookings(filter, cb) {
      cb(null, rows.filter((row) => Object.keys(filter).every((k) => row[k] === filter[k])).map(copy));
    },
    getBooking(id, cb) {
      cb(null, copy(rows.find((row) => row.id === id)));
    },
    deleteBooking(id, cb) {
      const i = rows.findIndex((row) => row.id === id);
      if (i >= 0) rows.splice(i, 1);
      cb(null, i >= 0);
    },
  };
}

module.exports = { createLegacyDb };
