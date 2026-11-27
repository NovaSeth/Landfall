'use strict';
// The old in-process db the polls module was written against. Callback style; every callback runs synchronously.
// Polls kept their ballots as an object { userId: optionId }. Being retired together with legacy/polls.js.
function createLegacyDb() {
  var polls = {};
  function clone(x) { return x == null ? null : JSON.parse(JSON.stringify(x)); }
  return {
    getPoll: function (id, cb) { cb(null, clone(polls[id] || null)); },
    savePoll: function (p, cb) { polls[p.pollId] = clone(p); cb(null); },
  };
}

module.exports = { createLegacyDb: createLegacyDb };
