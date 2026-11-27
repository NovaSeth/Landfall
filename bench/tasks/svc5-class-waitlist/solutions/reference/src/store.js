'use strict';

// In-memory store with the interface of the database client used in production: every method is asynchronous and
// returns copies, so a record read from the store is a snapshot, not a live object. Each method is one step (one
// statement or transaction in production); two calls are two steps, and other requests can run in between.
//
// Classes:  { id, title, instructor, startsAt (ISO 8601), capacity }   (written by the timetable with putClass)
// Members:  { id, name, email }                                       (written by the member directory)
// Bookings: { classId, memberId, bookedAt }
// Waitlist: per class, [{ memberId, joinedAt }] in the order people joined
function createStore() {
  const classes = new Map();
  const members = new Map();
  const bookings = new Map(); // class id -> Map(member id -> booking)
  const copy = (value) => (value == null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const bookingsOf = (classId) => {
    if (!bookings.has(classId)) bookings.set(classId, new Map());
    return bookings.get(classId);
  };
  const waitlists = new Map(); // class id -> [{ memberId, joinedAt }], first in line first
  const waitlistOf = (classId) => {
    if (!waitlists.has(classId)) waitlists.set(classId, []);
    return waitlists.get(classId);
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

    // In one step: books the member into the class unless it already holds `capacity` bookings, people are waiting
    // for a place (freed places go to the waitlist), or the member is booked already. Resolves to 'booked', 'full'
    // or 'duplicate'.
    async book(classId, memberId, capacity, bookedAt) {
      await roundTrip();
      const list = bookingsOf(classId);
      if (list.has(memberId)) return 'duplicate';
      if (list.size >= capacity || waitlistOf(classId).length > 0) return 'full';
      list.set(memberId, { classId, memberId, bookedAt });
      return 'booked';
    },

    // Removes a booking. Resolves to true when there was one.
    async cancelBooking(classId, memberId) {
      await roundTrip();
      return bookingsOf(classId).delete(memberId);
    },

    // In one step: removes the member's booking and, while the class has a free place and someone is waiting,
    // books the first on the waitlist into it. Resolves to { cancelled, promoted: [member ids] }.
    async cancelAndPromote(classId, memberId, capacity, at) {
      await roundTrip();
      const list = bookingsOf(classId);
      if (!list.delete(memberId)) return { cancelled: false, promoted: [] };
      const queue = waitlistOf(classId);
      const promoted = [];
      while (list.size < capacity && queue.length > 0) {
        const next = queue.shift();
        list.set(next.memberId, { classId, memberId: next.memberId, bookedAt: at });
        promoted.push(next.memberId);
      }
      return { cancelled: true, promoted };
    },

    // In one step: puts the member at the end of the class's waitlist when the class is full and the member is
    // neither booked nor waiting. Resolves to { result: 'waiting', position } or { result: 'not_full' | 'booked' |
    // 'duplicate' }.
    async joinWaitlist(classId, memberId, capacity, at) {
      await roundTrip();
      const list = bookingsOf(classId);
      const queue = waitlistOf(classId);
      if (list.has(memberId)) return { result: 'booked' };
      if (queue.some((entry) => entry.memberId === memberId)) return { result: 'duplicate' };
      if (list.size < capacity && queue.length === 0) return { result: 'not_full' };
      queue.push({ memberId, joinedAt: at });
      return { result: 'waiting', position: queue.length };
    },

    // Removes the member from the waitlist. Resolves to true when they were on it.
    async leaveWaitlist(classId, memberId) {
      await roundTrip();
      const queue = waitlistOf(classId);
      const index = queue.findIndex((entry) => entry.memberId === memberId);
      if (index === -1) return false;
      queue.splice(index, 1);
      return true;
    },

    // The member's place on the waitlist (1 for the first), or null.
    async waitlistPosition(classId, memberId) {
      await roundTrip();
      const index = waitlistOf(classId).findIndex((entry) => entry.memberId === memberId);
      return index === -1 ? null : index + 1;
    },

    async waitlistLength(classId) {
      await roundTrip();
      return waitlistOf(classId).length;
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
