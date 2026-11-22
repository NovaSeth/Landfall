'use strict';

// In-memory store with the production contract: values go in and come out as copies of plain JSON data.
function createMemoryStore() {
  const data = new Map();
  return {
    async get(key) {
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      data.set(key, JSON.stringify(value));
    },
    async delete(key) {
      data.delete(key);
    },
    // Everything stored, serialised; handy when debugging tests.
    dump() {
      return JSON.stringify([...data].map(([key, value]) => [key, JSON.parse(value)]));
    },
  };
}

module.exports = { createMemoryStore };
