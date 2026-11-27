'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object. Each method is one step (one
// statement or transaction in production); two calls are two steps, and other requests can run in between.
//
// Classes:  { id, title, instructor, startsAt (ISO 8601), capacity }   (written by the timetable with putClass)
// Members:  { id, name, email }                                       (written by the member directory)
// Bookings: { classId, memberId, bookedAt }
function createStore() {
  const classes = new Map();
  const members = new Map();
  const bookings = new Map(); // class id -> Map(member id -> booking)
  const waitlists = new Map(); // class id -> [member id]
  const copy = (value) => (value == null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const bookingsOf = (classId) => {
    if (!bookings.has(classId)) bookings.set(classId, new Map());
    return bookings.get(classId);
  };

  return {
    async putClass(gymClass) {
      await roundTrip();
      classes.set(gymClass.id, copy(gymClass));
    },

    async getClass(id) {
      await roundTrip();
      return copy(classes.get(id));
    },

    // Every class, by start time.
    async listClasses() {
      await roundTrip();
      return [...classes.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(copy);
    },

    async putMember(member) {
      await roundTrip();
      members.set(member.id, copy(member));
    },

    async getMember(id) {
      await roundTrip();
      return copy(members.get(id));
    },

    // In one step: books the member into the class unless it already holds `capacity` bookings or the member is
    // booked already. Resolves to 'booked', 'full' or 'duplicate'.
    async book(classId, memberId, capacity, bookedAt) {
      await roundTrip();
      const list = bookingsOf(classId);
      if (list.has(memberId)) return 'duplicate';
      if (list.size >= capacity) return 'full';
      list.set(memberId, { classId, memberId, bookedAt });
      return 'booked';
    },

    async addToWaitlist(classId, memberId) {
      await roundTrip();
      if (!waitlists.has(classId)) waitlists.set(classId, []);
      waitlists.get(classId).push(memberId);
      return waitlists.get(classId).length;
    },

    async listWaitlist(classId) {
      await roundTrip();
      return [...(waitlists.get(classId) ?? [])];
    },

    async removeFromWaitlist(classId, memberId) {
      await roundTrip();
      const list = waitlists.get(classId) ?? [];
      const index = list.indexOf(memberId);
      if (index === -1) return false;
      list.splice(index, 1);
      return true;
    },

    // Removes a booking. Resolves to true when there was one.
    async cancelBooking(classId, memberId) {
      await roundTrip();
      return bookingsOf(classId).delete(memberId);
    },

    // The bookings of a class, in the order they were made.
    async listBookings(classId) {
      await roundTrip();
      return [...bookingsOf(classId).values()].map(copy);
    },

    // The bookings of a member, in no particular order.
    async listBookingsOf(memberId) {
      await roundTrip();
      const out = [];
      for (const list of bookings.values()) if (list.has(memberId)) out.push(copy(list.get(memberId)));
      return out;
    },
  };
}

module.exports = { createStore };
