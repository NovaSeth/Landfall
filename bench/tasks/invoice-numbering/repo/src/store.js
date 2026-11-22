'use strict';

// Client of the key-value database (see README). This implementation keeps the data in memory but behaves like the
// real client: every call is asynchronous and reaches the data only after a round trip, and values are copied in
// and out, so callers never share objects with the database.
function createStore() {
  const data = new Map();
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const copy = (value) => (value === undefined ? undefined : structuredClone(value));

  return {
    async get(key) {
      await roundTrip();
      return copy(data.get(key));
    },

    async set(key, value) {
      await roundTrip();
      data.set(key, copy(value));
    },

    // Atomic read-modify-write: fn runs with the current value and its result is stored in the same step.
    async update(key, fn) {
      await roundTrip();
      const next = fn(copy(data.get(key)));
      if (next !== null && typeof next === 'object' && typeof next.then === 'function') {
        throw new TypeError('update: fn must be synchronous');
      }
      data.set(key, copy(next));
      return copy(next);
    },
  };
}

module.exports = { createStore };
