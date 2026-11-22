'use strict';

// In-memory ticket store with the interface of the database client used in production: every method is
// asynchronous and returns copies, so a ticket read from the store is a snapshot, not a live object.
function createStore() {
  const tickets = new Map();
  const copy = (ticket) => (ticket ? structuredClone(ticket) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a ticket. Resolves to true, or to false when a ticket with this id exists.
    async insert(ticket) {
      await roundTrip();
      if (tickets.has(ticket.id)) return false;
      tickets.set(ticket.id, copy(ticket));
      return true;
    },

    // The ticket with this id, or null.
    async get(id) {
      await roundTrip();
      return copy(tickets.get(id));
    },

    // Sets the given fields. Resolves to the updated ticket, or null when there is no ticket with this id.
    async update(id, changes) {
      await roundTrip();
      const ticket = tickets.get(id);
      if (!ticket) return null;
      Object.assign(ticket, copy(changes), { id });
      return copy(ticket);
    },

    // Resolves to true when a ticket was removed, false when there was none.
    async remove(id) {
      await roundTrip();
      return tickets.delete(id);
    },

    // Every ticket of every tenant, in insertion order.
    async list() {
      await roundTrip();
      return [...tickets.values()].map(copy);
    },
  };
}

module.exports = { createStore };
