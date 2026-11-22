'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const users = new Map(); // id -> user
  const emails = new Map(); // email -> id
  const sessions = new Map(); // id -> session
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    users: {
      // Adds a user. Resolves to true, or to false when the id or the email is taken.
      async insert(user) {
        await roundTrip();
        if (users.has(user.id) || emails.has(user.email)) return false;
        users.set(user.id, copy(user));
        emails.set(user.email, user.id);
        return true;
      },

      // The user with this id, or null.
      async get(id) {
        await roundTrip();
        return copy(users.get(id));
      },

      // The user with exactly this email, or null.
      async findByEmail(email) {
        await roundTrip();
        const id = emails.get(email);
        return id === undefined ? null : copy(users.get(id));
      },

      // Every user, in the order they were inserted.
      async list() {
        await roundTrip();
        return [...users.values()].map(copy);
      },

      // Replaces the whole record that has user.id. Resolves to true, or to false when there is no such user.
      async put(user) {
        await roundTrip();
        const old = users.get(user.id);
        if (!old) return false;
        if (old.email !== user.email) {
          if (emails.has(user.email)) return false;
          emails.delete(old.email);
          emails.set(user.email, user.id);
        }
        users.set(user.id, copy(user));
        return true;
      },

      // Sets the given fields in one step. Resolves to the updated user, or null when there is no such user.
      async update(id, changes) {
        await roundTrip();
        const user = users.get(id);
        if (!user) return null;
        const next = { ...user, ...copy(changes), id };
        if (next.email !== user.email) {
          if (emails.has(next.email)) return null;
          emails.delete(user.email);
          emails.set(next.email, id);
        }
        users.set(id, next);
        return copy(next);
      },
    },

    sessions: {
      // Adds a session ({ id, userId, ... }). Resolves to true, or to false when the id is taken.
      async insert(session) {
        await roundTrip();
        if (sessions.has(session.id)) return false;
        sessions.set(session.id, copy(session));
        return true;
      },

      // The session with this id, or null.
      async get(id) {
        await roundTrip();
        return copy(sessions.get(id));
      },

      // Resolves to true when a session was removed, false when there was none.
      async remove(id) {
        await roundTrip();
        return sessions.delete(id);
      },

      // Removes every session of a user. Resolves to how many there were.
      async removeForUser(userId) {
        await roundTrip();
        let removed = 0;
        for (const [id, session] of sessions) {
          if (session.userId === userId) {
            sessions.delete(id);
            removed += 1;
          }
        }
        return removed;
      },
    },
  };
}

module.exports = { createStore };
