'use strict';

// In-memory implementation of the store interface described in docs/spec.md. Values are kept as JSON text, so
// callers always get copies. latencyMs simulates the database round trip (0 means "next turn of the event loop").
function createMemoryStore({ latencyMs = 0 } = {}) {
  const data = new Map();
  const queues = new Map(); // key -> tail of the chain of writes to that key

  const roundTrip = () => new Promise((resolve) => (latencyMs > 0 ? setTimeout(resolve, latencyMs) : setImmediate(resolve)));
  const read = (key) => (data.has(key) ? JSON.parse(data.get(key)) : undefined);
  const write = (key, value) => {
    if (value === undefined) data.delete(key);
    else data.set(key, JSON.stringify(value));
  };

  // Writes to one key run one after another.
  function serialized(key, job) {
    const previous = queues.get(key) ?? Promise.resolve();
    const next = previous.then(job, job);
    const tail = next.catch(() => {});
    queues.set(key, tail);
    tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
    return next;
  }

  return {
    async get(key) {
      await roundTrip();
      return read(key);
    },
    async getMany(keys) {
      await roundTrip();
      return keys.map(read);
    },
    set(key, value) {
      return serialized(key, async () => {
        await roundTrip();
        write(key, value);
      });
    },
    update(key, fn) {
      return serialized(key, async () => {
        await roundTrip();
        const next = fn(read(key));
        write(key, next);
        return next === undefined ? undefined : JSON.parse(JSON.stringify(next));
      });
    },
    async list(prefix) {
      await roundTrip();
      return [...data.keys()].filter((key) => key.startsWith(prefix)).sort();
    },
  };
}

module.exports = { createMemoryStore };
