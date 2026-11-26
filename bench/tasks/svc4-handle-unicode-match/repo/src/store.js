'use strict';

// In memory, with the interface of the production database client: every method is asynchronous and returns copies.
function createStore() {
  const members = new Map(); // id -> member
  const byKey = new Map(); // key -> id
  const sessions = new Map();
  const posts = [];
  const inboxes = new Map();
  const applied = new Set();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async insertMember(member) {
      await roundTrip();
      if (byKey.has(member.key) || members.has(member.id)) return false;
      members.set(member.id, copy(member));
      byKey.set(member.key, member.id);
      return true;
    },
    async memberByKey(key) {
      await roundTrip();
      return copy(members.get(byKey.get(key)));
    },
    async memberById(id) {
      await roundTrip();
      return copy(members.get(id));
    },
    async listMembers() {
      await roundTrip();
      return [...members.values()].map(copy);
    },
    // Sets fields other than id and key. Resolves to the updated member, or null.
    async updateMember(id, changes) {
      await roundTrip();
      const member = members.get(id);
      if (!member) return null;
      const { id: _id, key: _key, ...rest } = copy(changes);
      Object.assign(member, rest);
      return copy(member);
    },
    // Changes a member's lookup key. Resolves to false when another member has that key or there is no such member.
    async setMemberKey(id, key) {
      await roundTrip();
      const member = members.get(id);
      if (!member) return false;
      const holder = byKey.get(key);
      if (holder !== undefined && holder !== id) return false;
      byKey.delete(member.key);
      member.key = key;
      byKey.set(key, id);
      return true;
    },
    async putSession(token, session) { await roundTrip(); sessions.set(token, copy(session)); },
    async getSession(token) { await roundTrip(); return copy(sessions.get(token)); },
    async insertPost(post) { await roundTrip(); posts.push(copy(post)); },
    async listPosts() { await roundTrip(); return posts.map(copy); },
    async addInboxEntry(memberId, entry) {
      await roundTrip();
      const list = inboxes.get(memberId) ?? [];
      list.push(copy(entry));
      inboxes.set(memberId, list);
    },
    async inbox(memberId) { await roundTrip(); return (inboxes.get(memberId) ?? []).map(copy); },
    async appliedMigrations() { await roundTrip(); return [...applied]; },
    async markMigrationApplied(id) { await roundTrip(); applied.add(id); },
  };
}

module.exports = { createStore };
