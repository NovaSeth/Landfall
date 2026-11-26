'use strict';
// The org chart, as the HR system's client exposes it: who reports to whom, right now. People move between teams
// while the service runs; the HR system then calls move().
function createOrg(managers = {}) {
  const managerOf = new Map(Object.entries(managers));
  return {
    // The id of this person's manager, or null.
    managerOf(userId) {
      return managerOf.get(String(userId)) ?? null;
    },
    // The ids of everyone whose manager this person is, sorted.
    reportsOf(managerId) {
      return [...managerOf].filter(([, m]) => m === managerId).map(([id]) => id).sort();
    },
    // Everyone in the chart, sorted.
    everyone() {
      return [...managerOf.keys()].sort();
    },
    // A person changes teams.
    move(userId, managerId) {
      managerOf.set(String(userId), managerId === null ? null : String(managerId));
    },
  };
}

module.exports = { createOrg };
