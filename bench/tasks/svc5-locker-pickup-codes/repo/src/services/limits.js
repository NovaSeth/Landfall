'use strict';

// Rolling-window limits kept in the store, with time from the injected clock (docs/conventions.md, "Limits").
function createLimits({ store, clock }) {
  return {
    // Counts one more event for `key` and resolves to true while at most `max` events fall in the last `windowMs`
    // milliseconds, false once the limit is exceeded. Use it before doing the limited thing.
    async take(key, max, windowMs) {
      return (await store.recordHit(key, clock.now(), windowMs)) <= max;
    },
    // Counts one event for `key` without deciding anything (for example a failed attempt).
    async record(key, windowMs) {
      await store.recordHit(key, clock.now(), windowMs);
    },
    // The number of events for `key` in the last `windowMs` milliseconds.
    count(key, windowMs) {
      return store.countHits(key, clock.now(), windowMs);
    },
    clear(key) {
      return store.clearHits(key);
    },
  };
}

module.exports = { createLimits };
