'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object.
function createStore() {
  const parcels = new Map(); // id -> parcel
  const hits = new Map(); // limiter key -> [timestamps]
  const copy = (value) => (value == null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a parcel. Resolves to false when the id exists, or when another parcel is waiting in the same locker.
    async insertParcel(parcel) {
      await roundTrip();
      if (parcels.has(parcel.id)) return false;
      for (const other of parcels.values()) {
        if (other.status === 'waiting' && other.lockerId === parcel.lockerId) return false;
      }
      parcels.set(parcel.id, copy(parcel));
      return true;
    },

    async getParcel(id) {
      await roundTrip();
      return copy(parcels.get(id));
    },

    // The parcel waiting in a locker, or null.
    async findWaitingInLocker(lockerId) {
      await roundTrip();
      for (const parcel of parcels.values()) {
        if (parcel.status === 'waiting' && parcel.lockerId === lockerId) return copy(parcel);
      }
      return null;
    },

    // Every parcel of a resident, oldest first.
    async listParcelsOf(residentId) {
      await roundTrip();
      return [...parcels.values()].filter((p) => p.residentId === residentId).map(copy);
    },

    // Sets the given fields in one step, but only when every field of `expected` still has the given value (for
    // example { status: 'waiting' }). Resolves to the updated parcel, or null when there is no such parcel or it no
    // longer matches `expected`.
    async updateParcel(id, changes, expected = {}) {
      await roundTrip();
      const parcel = parcels.get(id);
      if (!parcel) return null;
      for (const [field, value] of Object.entries(expected)) if (parcel[field] !== value) return null;
      Object.assign(parcel, copy(changes), { id });
      return copy(parcel);
    },

    // Records one event for a limiter key at time `at` and resolves to the number of events in (at - windowMs, at].
    // Events older than the window are forgotten.
    async recordHit(key, at, windowMs) {
      await roundTrip();
      const list = (hits.get(key) ?? []).filter((t) => t > at - windowMs);
      list.push(at);
      hits.set(key, list);
      return list.length;
    },

    // The number of events for a limiter key in (at - windowMs, at], without recording one.
    async countHits(key, at, windowMs) {
      await roundTrip();
      return (hits.get(key) ?? []).filter((t) => t > at - windowMs).length;
    },

    // Forgets every event of a limiter key.
    async clearHits(key) {
      await roundTrip();
      hits.delete(key);
    },
  };
}

module.exports = { createStore };
