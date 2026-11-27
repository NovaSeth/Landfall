'use strict';
// The poll store, with the interface of the database client used in production: every method is asynchronous
// (each call is a round trip) and returns copies, so a record read from the store is a snapshot, not a live object.
//
// A poll: { pollId, title, createdBy, createdAt, closesAt, anonymous, options: [{ id, label }],
//           ballots: [{ userId, optionId }] }                    (at most one ballot per userId)
function createStore() {
  const polls = new Map();
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Adds a poll. Resolves to true, or to false when the id is taken.
    async addPoll(poll) {
      await roundTrip();
      if (polls.has(poll.pollId)) return false;
      polls.set(poll.pollId, { ballots: [], ...copy(poll) });
      return true;
    },

    // The poll with this id, or null.
    async getPoll(pollId) {
      await roundTrip();
      return copy(polls.get(pollId));
    },

    // Replaces the given fields of a poll. Resolves to the updated poll, or null.
    async updatePoll(pollId, changes) {
      await roundTrip();
      const poll = polls.get(pollId);
      if (!poll) return null;
      Object.assign(poll, copy(changes), { pollId });
      return copy(poll);
    },

    // Records userId's ballot in one step, replacing their earlier one. Resolves to { previous } (the option id of
    // the ballot it replaced, or null), or to null when there is no such poll.
    async castVote(pollId, userId, optionId) {
      await roundTrip();
      const poll = polls.get(pollId);
      if (!poll) return null;
      const existing = poll.ballots.find((b) => b.userId === userId);
      const previous = existing ? existing.optionId : null;
      if (existing) existing.optionId = optionId;
      else poll.ballots.push({ userId, optionId });
      return { previous };
    },
  };
}

module.exports = { createStore };
