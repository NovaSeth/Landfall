'use strict';

// In-memory webhook store. Ids are sequential so tests stay deterministic.
function createMemoryStore() {
  const byCustomer = new Map();
  let nextId = 1;
  return {
    add(customerId, fields) {
      const webhook = { id: `wh_${nextId++}`, ...fields };
      if (!byCustomer.has(customerId)) byCustomer.set(customerId, []);
      byCustomer.get(customerId).push(webhook);
      return webhook;
    },
    list(customerId) {
      return (byCustomer.get(customerId) ?? []).map((webhook) => ({ ...webhook }));
    },
  };
}

module.exports = { createMemoryStore };
