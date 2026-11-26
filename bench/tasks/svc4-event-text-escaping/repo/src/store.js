'use strict';

// Events and RSVPs, in memory, with the interface of the database client used in production: every method is
// asynchronous and returns copies.
function createStore() {
  const events = new Map();
  const rsvps = new Map(); // event id -> array of RSVPs
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async insertEvent(event) {
      await roundTrip();
      if (events.has(event.id)) return false;
      events.set(event.id, copy(event));
      return true;
    },
    async getEvent(id) {
      await roundTrip();
      return copy(events.get(id));
    },
    async updateEvent(id, changes) {
      await roundTrip();
      const event = events.get(id);
      if (!event) return null;
      Object.assign(event, copy(changes), { id });
      return copy(event);
    },
    async listEvents() {
      await roundTrip();
      return [...events.values()].map(copy);
    },
    // Adds an RSVP. Resolves to false when this event already has one with the same emailKey.
    async addRsvp(eventId, rsvp) {
      await roundTrip();
      const list = rsvps.get(eventId) ?? [];
      if (list.some((r) => r.emailKey === rsvp.emailKey)) return false;
      list.push(copy(rsvp));
      rsvps.set(eventId, list);
      return true;
    },
    async listRsvps(eventId) {
      await roundTrip();
      return (rsvps.get(eventId) ?? []).map(copy);
    },
  };
}

module.exports = { createStore };
