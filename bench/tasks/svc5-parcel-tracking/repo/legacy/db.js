'use strict';
// The old in-process db the tracking module was written against. Callback style; every callback runs synchronously.
// Being retired together with legacy/tracking.js.
function createLegacyDb() {
  var parcels = {};
  function clone(x) { return x == null ? null : JSON.parse(JSON.stringify(x)); }
  return {
    getParcel: function (tracking, cb) { cb(null, clone(parcels[tracking] || null)); },
    saveParcel: function (p, cb) { parcels[p.tracking] = clone(p); cb(null); },
  };
}

module.exports = { createLegacyDb: createLegacyDb };
