'use strict';
// The old storage (being retired): plain maps inside the process. Reads and writes are synchronous and hand out
// the stored objects themselves.

function createMemStore() {
  const tables = new Map();
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map());
    return tables.get(name);
  };
  return {
    get: (name, id) => table(name).get(id) ?? null,
    set: (name, id, row) => { table(name).set(id, row); },
    all: (name) => [...table(name).values()],
  };
}

module.exports = { createMemStore };
