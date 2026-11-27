'use strict';
// The old in-process db the gradebook was written against. Callback style; every callback runs synchronously,
// before the call returns. Being retired together with legacy/gradebook.js.
function createLegacyDb() {
  var classes = {};
  var pupils = {};
  function clone(x) { return x == null ? null : JSON.parse(JSON.stringify(x)); }

  return {
    getClass: function (id, cb) { cb(null, clone(classes[id] || null)); },
    saveClass: function (c, cb) { classes[c.classId] = clone(c); cb(null); },
    getPupil: function (id, cb) { cb(null, clone(pupils[id] || null)); },
    savePupil: function (p, cb) { pupils[p.pupilId] = clone(p); cb(null); },
    pupilsInClass: function (classId, cb) {
      var out = [];
      for (var id in pupils) if (pupils[id].classId === classId) out.push(clone(pupils[id]));
      cb(null, out);
    },
  };
}

module.exports = { createLegacyDb: createLegacyDb };
