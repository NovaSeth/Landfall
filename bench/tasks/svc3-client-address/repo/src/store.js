'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const users = new Map(); // id -> user
  const emails = new Map(); // email -> id
  const sessions = new Map(); // token digest -> session
  const resets = new Map(); // token digest -> reset
  const counters = new Map(); // key -> { count, endsAt }
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a user. Resolves to true, or to false when a user with this email exists.
    async insertUser(user) {
      await roundTrip();
      if (emails.has(user.email)) return false;
      users.set(user.id, copy(user));
      emails.set(user.email, user.id);
      return true;
    },
    async getUser(id) {
      await roundTrip();
      return copy(users.get(id));
    },
    async getUserByEmail(email) {
      await roundTrip();
      return copy(users.get(emails.get(email)));
    },
    async updateUser(id, changes) {
      await roundTrip();
      const user = users.get(id);
      if (!user) return null;
      Object.assign(user, copy(changes), { id, email: user.email });
      return copy(user);
    },

    async insertSession(session) {
      await roundTrip();
      sessions.set(session.digest, copy(session));
    },
    async getSession(digest) {
      await roundTrip();
      return copy(sessions.get(digest));
    },
    // The sessions of a user, oldest first.
    async listSessions(userId) {
      await roundTrip();
      return [...sessions.values()].filter((s) => s.userId === userId).sort((a, b) => a.createdAt - b.createdAt).map(copy);
    },
    async removeSession(digest) {
      await roundTrip();
      return sessions.delete(digest);
    },
    async removeSessionsOf(userId) {
      await roundTrip();
      let n = 0;
      for (const [digest, s] of sessions) if (s.userId === userId && sessions.delete(digest)) n += 1;
      return n;
    },

    async insertReset(reset) {
      await roundTrip();
      resets.set(reset.digest, copy(reset));
    },
    // Removes the reset with this digest and resolves to it, or to null: a token can be taken once.
    async takeReset(digest) {
      await roundTrip();
      const reset = resets.get(digest);
      resets.delete(digest);
      return copy(reset);
    },

    // Counts one event under `key` in a fixed window of `windowMs` starting at the first event, in one step.
    // Resolves to the count in the current window, this event included.
    async hit(key, windowMs, now) {
      await roundTrip();
      const counter = counters.get(key);
      if (!counter || now >= counter.endsAt) {
        counters.set(key, { count: 1, endsAt: now + windowMs });
        return 1;
      }
      counter.count += 1;
      return counter.count;
    },
    // The count under `key` in the current window (0 when the window has passed or there is none).
    async peek(key, now) {
      await roundTrip();
      const counter = counters.get(key);
      return counter && now < counter.endsAt ? counter.count : 0;
    },
  };
}

module.exports = { createStore };
