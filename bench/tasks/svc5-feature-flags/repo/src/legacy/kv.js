'use strict';
// LEGACY. The old key-value layer: in-process, synchronous underneath, error-first callbacks on top. Values are
// strings (the module stores JSON).
function createLegacyKv() {
  const data = new Map();
  return {
    get(key, cb) {
      cb(null, data.has(key) ? data.get(key) : null);
    },
    set(key, value, cb) {
      data.set(key, String(value));
      cb(null);
    },
  };
}

module.exports = { createLegacyKv };
