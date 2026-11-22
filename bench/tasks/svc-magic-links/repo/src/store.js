'use strict';

// In-memory account store. The back office seeds it with addAccount(); the sign-in service reads and updates accounts
// through the other methods. Every method returns a copy, so callers cannot change stored records by accident.
function createStore() {
  const accounts = new Map(); // id -> account
  const idByEmail = new Map(); // stored address -> id
  let nextId = 1;
  const copy = (account) => (account ? { ...account } : null);

  return {
    // Adds an account and returns { id, email, name }. The address is stored exactly as given.
    addAccount({ email, name }) {
      const account = { id: nextId++, email: String(email), name: String(name ?? '') };
      if (idByEmail.has(account.email)) throw new Error('address already in use');
      accounts.set(account.id, account);
      idByEmail.set(account.email, account.id);
      return copy(account);
    },

    // The account with this id, or null.
    getAccount(id) {
      return copy(accounts.get(id));
    },

    // The account whose stored address is exactly this string, or null.
    findAccountByEmail(email) {
      const id = idByEmail.get(email);
      return id === undefined ? null : copy(accounts.get(id));
    },

    // Changes the given fields of an account and returns the updated copy, or null for an unknown id.
    updateAccount(id, changes) {
      const account = accounts.get(id);
      if (!account) return null;
      if (changes.email !== undefined && String(changes.email) !== account.email) {
        const email = String(changes.email);
        if (idByEmail.has(email)) throw new Error('address already in use');
        idByEmail.delete(account.email);
        idByEmail.set(email, account.id);
        account.email = email;
      }
      if (changes.name !== undefined) account.name = String(changes.name);
      return copy(account);
    },
  };
}

module.exports = { createStore };
