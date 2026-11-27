'use strict';
// The loyalty store, with the interface of the database client used in production: every method is asynchronous
// (each call is a round trip) and returns copies, so a record read from the store is a snapshot, not a live object.
//
// A member: { memberNo, displayName, tier: 'green' | 'gold', pointsBalance, marketingOptIn, joinedAt }
// An entry: { id, memberNo, type: 'earn' | 'redeem' | 'adjust', points, at, ref, receipt? }
function createStore() {
  const members = new Map();
  const entries = [];
  const byReceipt = new Map();
  let nextId = 1;
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a member. Resolves to true, or to false when the member number is taken.
    async addMember(member) {
      await roundTrip();
      if (members.has(member.memberNo)) return false;
      members.set(member.memberNo, copy(member));
      return true;
    },

    // The member with this number, or null.
    async getMember(memberNo) {
      await roundTrip();
      return copy(members.get(memberNo));
    },

    // Sets the given fields of a member. Resolves to the updated member, or null when there is none.
    async updateMember(memberNo, changes) {
      await roundTrip();
      const member = members.get(memberNo);
      if (!member) return null;
      Object.assign(member, copy(changes));
      return copy(member);
    },

    // Adds `delta` to the member's pointsBalance in one step. When the new balance would be below `min`, nothing
    // changes. Resolves to { ok, balance } (balance after the call), or to null when there is no such member.
    async changeBalance(memberNo, delta, { min = -Infinity } = {}) {
      await roundTrip();
      const member = members.get(memberNo);
      if (!member) return null;
      const next = member.pointsBalance + delta;
      if (next < min) return { ok: false, balance: member.pointsBalance };
      member.pointsBalance = next;
      return { ok: true, balance: next };
    },

    // Appends an entry and gives it the next id. An entry with a `receipt` is unique by receipt: when one with the
    // same receipt exists, nothing is added. Resolves to { inserted: true, entry } or { inserted: false, entry: existing }.
    async addEntry(entry) {
      await roundTrip();
      if (entry.receipt !== undefined && byReceipt.has(entry.receipt)) return { inserted: false, entry: copy(byReceipt.get(entry.receipt)) };
      const stored = { ...copy(entry), id: nextId };
      nextId += 1;
      entries.push(stored);
      if (stored.receipt !== undefined) byReceipt.set(stored.receipt, stored);
      return { inserted: true, entry: copy(stored) };
    },

    // The entry recorded for a receipt, or null.
    async findEntryByReceipt(receipt) {
      await roundTrip();
      return copy(byReceipt.get(receipt));
    },

    // The member's entries in the order they were added (oldest first).
    async entriesFor(memberNo) {
      await roundTrip();
      return entries.filter((e) => e.memberNo === memberNo).map(copy);
    },
  };
}

module.exports = { createStore };
