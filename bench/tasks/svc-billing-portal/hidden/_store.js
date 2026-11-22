'use strict';
// Shared by the hidden checks: the store interface from docs/spec.md, implemented independently of the project's
// own src/store.js so that the checks depend only on the specified interface. Every call costs one simulated round
// trip of `latencyMs` (settable at any time; 0 means "next turn of the event loop"). Values are kept as JSON text.
function createStore({ latencyMs = 1 } = {}) {
  const data = new Map();
  const queues = new Map();
  const state = { latencyMs, calls: 0 };

  const roundTrip = () => {
    state.calls += 1;
    return new Promise((resolve) => (state.latencyMs > 0 ? setTimeout(resolve, state.latencyMs) : setImmediate(resolve)));
  };
  const read = (key) => (data.has(key) ? JSON.parse(data.get(key)) : undefined);
  const write = (key, value) => {
    if (value === undefined) data.delete(key);
    else data.set(key, JSON.stringify(value));
  };
  const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const checkKey = (key) => {
    if (typeof key !== 'string') throw new TypeError(`store keys are strings, got ${typeof key}`);
  };
  function serialized(key, job) {
    const previous = queues.get(key) ?? Promise.resolve();
    const next = previous.then(job, job);
    const tail = next.catch(() => {});
    queues.set(key, tail);
    tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return next;
  }

  return {
    state,
    async get(key) {
      checkKey(key);
      await roundTrip();
      return read(key);
    },
    async getMany(keys) {
      if (!Array.isArray(keys)) throw new TypeError('getMany takes an array of keys');
      keys.forEach(checkKey);
      await roundTrip();
      return keys.map(read);
    },
    set(key, value) {
      checkKey(key);
      return serialized(key, async () => {
        await roundTrip();
        write(key, value);
      });
    },
    update(key, fn) {
      checkKey(key);
      return serialized(key, async () => {
        await roundTrip();
        const next = fn(read(key));
        if (next !== null && typeof next === 'object' && typeof next.then === 'function') throw new TypeError('update: fn must be synchronous');
        write(key, next);
        return copy(next);
      });
    },
    async list(prefix) {
      if (typeof prefix !== 'string') throw new TypeError('list takes a string prefix');
      await roundTrip();
      return [...data.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
  };
}

module.exports = { createStore };
