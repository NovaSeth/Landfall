'use strict';
// The parcel store, with the interface of the database client used in production: every method is asynchronous
// (each call is a round trip) and returns copies, so a record read from the store is a snapshot, not a live object.
//
// A parcel: { tracking, merchantId, createdAt,
//             recipient: { name, phone, email, street, city, postcode },
//             events: [{ at, code, depot, note, window, scannedBy, gps }] }   (events oldest first)
function createStore() {
  const parcels = new Map();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a parcel. Resolves to true, or to false when the tracking number is taken.
    async addParcel(parcel) {
      await roundTrip();
      if (parcels.has(parcel.tracking)) return false;
      parcels.set(parcel.tracking, { events: [], ...copy(parcel) });
      return true;
    },

    // The parcel with this tracking number, or null.
    async getParcel(tracking) {
      await roundTrip();
      return copy(parcels.get(tracking));
    },

    // Appends an event to a parcel in one step. Resolves to the updated parcel, or null when there is none.
    async addEvent(tracking, event) {
      await roundTrip();
      const parcel = parcels.get(tracking);
      if (!parcel) return null;
      parcel.events.push(copy(event));
      return copy(parcel);
    },
  };
}

module.exports = { createStore };
