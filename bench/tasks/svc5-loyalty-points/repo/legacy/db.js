'use strict';
// The old in-process db the loyalty module was written against. Callback style; every callback runs synchronously,
// before the call returns. Being retired together with legacy/loyalty.js.
function createLegacyDb() {
  var members = {};
  var entries = [];
  var nextId = 1;
  function clone(x) { return x == null ? null : JSON.parse(JSON.stringify(x)); }

  return {
    getMember: function (memberNo, cb) { cb(null, clone(members[memberNo] || null)); },
    saveMember: function (member, cb) { members[member.memberNo] = clone(member); cb(null); },
    findEntryByReceipt: function (receipt, cb) {
      for (var i = 0; i < entries.length; i++) if (entries[i].receipt === receipt) return cb(null, clone(entries[i]));
      cb(null, null);
    },
    addEntry: function (entry, cb) {
      var e = clone(entry);
      e.id = nextId++;
      entries.push(e);
      cb(null, e.id);
    },
    listEntries: function (memberNo, cb) {
      cb(null, entries.filter(function (e) { return e.memberNo === memberNo; }).map(clone));
    },
  };
}

module.exports = { createLegacyDb: createLegacyDb };
