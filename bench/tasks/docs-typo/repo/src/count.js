'use strict';

// Counts distinct lines. Entries come out most frequent first; ties keep first-seen order.
function createCounter({ ignoreCase = false } = {}) {
  const counts = new Map(); // key -> { line, count, order }
  return {
    add(line) {
      const key = ignoreCase ? line.toLowerCase() : line;
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { line, count: 1, order: counts.size });
    },
    entries() {
      return [...counts.values()]
        .sort((a, b) => b.count - a.count || a.order - b.order)
        .map(({ line, count }) => ({ line, count }));
    },
  };
}

module.exports = { createCounter };
