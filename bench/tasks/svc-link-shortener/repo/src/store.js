'use strict';

// In-memory link store with the interface of the database client used in production: every method is
// asynchronous and returns copies, so a link read from the store is a snapshot, not a live object.
function createStore() {
  const links = new Map();
  const copy = (link) => (link ? structuredClone(link) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a link. Resolves to true, or to false when a link with this alias exists (aliases are unique).
    async insert(link) {
      await roundTrip();
      if (links.has(link.alias)) return false;
      links.set(link.alias, copy(link));
      return true;
    },

    // The link with this alias, or null.
    async get(alias) {
      await roundTrip();
      return copy(links.get(alias));
    },

    // Sets the given fields. Resolves to the updated link, or null when there is no link with this alias.
    async update(alias, changes) {
      await roundTrip();
      const link = links.get(alias);
      if (!link) return null;
      Object.assign(link, copy(changes), { alias });
      return copy(link);
    },

    // Adds `by` to a numeric field in one step. Resolves to the new value, or null when there is no such link.
    async increment(alias, field, by = 1) {
      await roundTrip();
      const link = links.get(alias);
      if (!link) return null;
      link[field] = (Number(link[field]) || 0) + by;
      return link[field];
    },

    // Resolves to true when a link was removed, false when there was none.
    async remove(alias) {
      await roundTrip();
      return links.delete(alias);
    },
  };
}

module.exports = { createStore };
