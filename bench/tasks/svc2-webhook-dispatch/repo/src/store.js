'use strict';

// In-memory record store with the interface of the database client used in production: every method is
// asynchronous and returns copies, so a record read from the store is a snapshot, not a live object.
// A record is a plain object with a string `id`.
function createStore() {
  const records = new Map();
  const copy = (record) => (record ? structuredClone(record) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const matches = (record, fields) => Object.keys(fields).every((key) => record[key] === fields[key]);

  return {
    // The record with this id, or null.
    async get(id) {
      await roundTrip();
      return copy(records.get(id));
    },

    // Stores the record under record.id, replacing any record with that id. Resolves to a copy of it.
    async put(record) {
      await roundTrip();
      if (!record || typeof record.id !== 'string') throw new TypeError('a record needs a string id');
      records.set(record.id, copy(record));
      return copy(record);
    },

    // Every record whose fields equal (===) those of filter, in the order the records were first stored.
    async list(filter = {}) {
      await roundTrip();
      return [...records.values()].filter((record) => matches(record, filter)).map(copy);
    },

    // Resolves to true when a record was removed, false when there was none.
    async remove(id) {
      await roundTrip();
      return records.delete(id);
    },

    // Compare-and-set in one step: when the record exists and each field of `expected` equals (===) the record's,
    // sets the fields of `changes` and resolves to the updated record. Otherwise changes nothing and resolves to null.
    async updateIf(id, expected, changes) {
      await roundTrip();
      const record = records.get(id);
      if (!record || !matches(record, expected)) return null;
      Object.assign(record, copy(changes), { id });
      return copy(record);
    },
  };
}

module.exports = { createStore };
