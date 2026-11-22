'use strict';

// In-memory data store. The server and the tests get one injected; nothing here is process-global.
// users: user records; sessions: { token: userId }; invoices: [{ id, tenantId, number, total }].
function createStore({ users = [], sessions = {}, invoices = [] } = {}) {
  const byId = new Map(users.map((user) => [user.id, { ...user }]));
  const tokens = new Map(Object.entries(sessions));

  return {
    getUser(id) {
      return byId.get(id) ?? null;
    },
    userForToken(token) {
      return tokens.has(token) ? byId.get(tokens.get(token)) ?? null : null;
    },
    // Applies the given changes to the stored record and returns it; null when there is no such user.
    updateUser(id, changes) {
      const user = byId.get(id);
      if (!user) return null;
      Object.assign(user, changes);
      return user;
    },
    listInvoices(tenantId) {
      return invoices.filter((invoice) => invoice.tenantId === tenantId);
    },
  };
}

module.exports = { createStore };
