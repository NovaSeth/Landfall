'use strict';

// Sliding-window counters: remembers when events happened per key and counts those within the window.
// Old entries are dropped as keys are touched, and a sweep every `sweepEvery` calls drops idle keys.
function createWindowCounter({ windowMs, clock, sweepEvery = 1000 }) {
  const events = new Map(); // key -> array of times, oldest first
  let calls = 0;

  const fresh = (key, now) => {
    const times = events.get(key);
    if (!times) return [];
    const kept = times.filter((t) => now - t < windowMs);
    if (kept.length) events.set(key, kept);
    else events.delete(key);
    return kept;
  };
  const sweep = (now) => {
    calls += 1;
    if (calls % sweepEvery !== 0) return;
    for (const key of [...events.keys()]) fresh(key, now);
  };

  return {
    // How many events this key had in the window.
    count(key) {
      const now = clock.now();
      sweep(now);
      return fresh(key, now).length;
    },
    // Records one event for this key.
    add(key) {
      const now = clock.now();
      const times = fresh(key, now);
      times.push(now);
      events.set(key, times);
    },
    size: () => events.size,
  };
}

module.exports = { createWindowCounter };
