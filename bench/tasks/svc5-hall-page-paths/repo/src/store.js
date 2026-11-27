'use strict';

// The association's data, with the interface of the database client used in production: every method is
// asynchronous and returns copies. seed: { events, members, minutes }, arrays of plain objects.
//   event   { slug, title, date, description }
//   member  { name, email, phone, role }
//   minutes { slug, title, text }
function createStore(seed = {}) {
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const events = new Map((seed.events ?? []).map((e) => [e.slug, copy(e)]));
  const members = (seed.members ?? []).map(copy);
  const minutes = new Map((seed.minutes ?? []).map((m) => [m.slug, copy(m)]));

  return {
    // Every event, ordered by date and then slug.
    async listEvents() {
      await roundTrip();
      return [...events.values()].sort((a, b) => a.date.localeCompare(b.date) || a.slug.localeCompare(b.slug)).map(copy);
    },
    async getEvent(slug) {
      await roundTrip();
      return copy(events.get(slug));
    },
    // Resolves to true, or to false when an event with this slug exists.
    async insertEvent(event) {
      await roundTrip();
      if (events.has(event.slug)) return false;
      events.set(event.slug, copy(event));
      return true;
    },
    // Resolves to true when an event was removed.
    async removeEvent(slug) {
      await roundTrip();
      return events.delete(slug);
    },
    // Every member, ordered by name.
    async listMembers() {
      await roundTrip();
      return [...members].sort((a, b) => a.name.localeCompare(b.name)).map(copy);
    },
    // Every set of minutes, newest slug first.
    async listMinutes() {
      await roundTrip();
      return [...minutes.values()].sort((a, b) => b.slug.localeCompare(a.slug)).map(copy);
    },
    async getMinutes(slug) {
      await roundTrip();
      return copy(minutes.get(slug));
    },
  };
}

module.exports = { createStore };
