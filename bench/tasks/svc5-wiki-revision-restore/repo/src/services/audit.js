'use strict';

// The audit trail of a space (docs/conventions.md, "Audit"): who changed what and when. Space owners read it.
function createAudit({ store, clock, access }) {
  return {
    // Records one write: `action` such as 'page.saved', `target` such as 'page:handbook'.
    record(spaceId, actor, action, target) {
      return store.appendAudit(spaceId, { at: new Date(clock.now()).toISOString(), actor: actor.id, action, target });
    },

    async list(actor, spaceId) {
      await access.requireRole(actor, spaceId, 'owner');
      return store.listAudit(spaceId);
    },
  };
}

module.exports = { createAudit };
