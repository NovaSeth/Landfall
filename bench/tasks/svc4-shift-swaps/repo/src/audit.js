'use strict';
// The audit trail: an append-only list of who changed what. In production it is a separate write-only service.
// An entry is { at, actorId, action, targetId, teamId }; docs/conventions.md says how actions are named.

function createAuditLog() {
  const entries = [];
  return {
    async record(entry) {
      await new Promise((resolve) => setImmediate(resolve));
      entries.push(Object.freeze({ ...entry }));
    },
    // Every entry so far, oldest first.
    async entries() {
      return entries.map((entry) => ({ ...entry }));
    },
  };
}

module.exports = { createAuditLog };
