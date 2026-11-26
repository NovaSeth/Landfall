'use strict';

// The in-process response cache: values with a time to live. Expired entries are dropped when they are read and
// by a sweep every `sweepEvery` writes.
function createCache({ clock = { now: () => Date.now() }, sweepEvery = 500 } = {}) {
  const entries = new Map(); // key -> { value, expires }
  let writes = 0;

  const sweep = () => {
    const now = clock.now();
    for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
  };

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expires <= clock.now()) {
        entries.delete(key);
        return undefined;
      }
      return structuredClone(entry.value);
    },
    set(key, value, ttlMs) {
      entries.set(key, { value: structuredClone(value), expires: clock.now() + ttlMs });
      writes += 1;
      if (writes % sweepEvery === 0) sweep();
    },
    delete(key) {
      return entries.delete(key);
    },
    keys() {
      return [...entries.keys()];
    },
    // Number of entries, expired ones included until they are dropped.
    size() {
      return entries.size;
    },
    clear() {
      entries.clear();
    },
    // For inspection: every stored value (copies).
    values() {
      return [...entries.values()].map((e) => structuredClone(e.value));
    },
  };
}

module.exports = { createCache };
