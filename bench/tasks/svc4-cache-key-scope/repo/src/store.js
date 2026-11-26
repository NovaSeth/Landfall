'use strict';

// Classes, members' profiles and bookings, in memory, with the interface of the production database client: every
// method is asynchronous and returns copies.
function createStore({ classes = [], members = [] } = {}) {
  const classMap = new Map(classes.map((c) => [c.id, structuredClone(c)]));
  const memberMap = new Map(members.map((m) => [m.id, { lang: null, balance: 0, ...structuredClone(m) }]));
  const bookings = new Map(); // class id -> Set of member ids
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async listClasses() { await roundTrip(); return [...classMap.values()].map(copy); },
    async getClass(id) { await roundTrip(); return copy(classMap.get(id)); },
    async getMember(id) { await roundTrip(); return copy(memberMap.get(id)); },
    async setMemberLanguage(id, lang) {
      await roundTrip();
      const member = memberMap.get(id);
      if (!member) return null;
      member.lang = lang;
      return copy(member);
    },
    async addToBalance(id, amount) {
      await roundTrip();
      const member = memberMap.get(id);
      if (!member) return null;
      member.balance += amount;
      return member.balance;
    },
    async book(classId, memberId) {
      await roundTrip();
      const cls = classMap.get(classId);
      const set = bookings.get(classId) ?? new Set();
      if (!cls || set.has(memberId) || set.size >= cls.capacity) return false;
      set.add(memberId);
      bookings.set(classId, set);
      return true;
    },
    async cancel(classId, memberId) {
      await roundTrip();
      return bookings.get(classId)?.delete(memberId) ?? false;
    },
    async bookingsOf(memberId) {
      await roundTrip();
      return [...bookings.entries()].filter(([, set]) => set.has(memberId)).map(([classId]) => classId);
    },
    async countBookings(classId) { await roundTrip(); return bookings.get(classId)?.size ?? 0; },
  };
}

module.exports = { createStore };
