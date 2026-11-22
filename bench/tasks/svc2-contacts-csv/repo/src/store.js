'use strict';

// In-memory contact store with the interface of the document database used in production: every method is
// asynchronous and returns copies, so a contact read from the store is a snapshot, not a live object. Documents are
// kept by id; there is no other index and no uniqueness constraint besides the id.
function createStore() {
  const contacts = new Map();
  const imports = new Map();
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Stores a new contact (an object with an id) and resolves to a copy of it.
    async insertContact(contact) {
      await roundTrip();
      if (typeof contact?.id !== 'string' || contacts.has(contact.id)) throw new Error('insertContact: a new string id is required');
      contacts.set(contact.id, copy(contact));
      return copy(contact);
    },

    // The contact with this id, or null.
    async getContact(id) {
      await roundTrip();
      return copy(contacts.get(id));
    },

    // Sets the given fields. Resolves to the updated contact, or null when there is no contact with this id.
    async updateContact(id, changes) {
      await roundTrip();
      const contact = contacts.get(id);
      if (!contact) return null;
      Object.assign(contact, copy(changes), { id });
      return copy(contact);
    },

    // Every contact of the team, in no particular order.
    async listContacts(teamId) {
      await roundTrip();
      const out = [];
      for (const contact of contacts.values()) if (contact.teamId === teamId) out.push(copy(contact));
      return out;
    },

    // Stores an import report (an object with an id) and resolves to a copy of it.
    async insertImport(report) {
      await roundTrip();
      if (typeof report?.id !== 'string' || imports.has(report.id)) throw new Error('insertImport: a new string id is required');
      imports.set(report.id, copy(report));
      return copy(report);
    },

    // The import report with this id, or null.
    async getImport(id) {
      await roundTrip();
      return copy(imports.get(id));
    },
  };
}

module.exports = { createStore };
