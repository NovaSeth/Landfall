'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const pages = new Map(); // name -> { name, text, updatedAt, updatedBy }
  const sessions = new Map(); // id -> { id, username, createdAt }
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async getPage(name) {
      await roundTrip();
      return copy(pages.get(name));
    },
    // Creates or replaces a page.
    async putPage(page) {
      await roundTrip();
      pages.set(page.name, copy(page));
      return copy(page);
    },
    // Every page, most recently changed first.
    async listPages() {
      await roundTrip();
      return [...pages.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(copy);
    },

    async insertSession(session) {
      await roundTrip();
      sessions.set(session.id, copy(session));
    },
    async getSession(id) {
      await roundTrip();
      return copy(sessions.get(id));
    },
    async removeSession(id) {
      await roundTrip();
      return sessions.delete(id);
    },
  };
}

module.exports = { createStore };
