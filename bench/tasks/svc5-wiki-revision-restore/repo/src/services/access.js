'use strict';
const { fail } = require('../errors.js');

const RANK = Object.freeze({ viewer: 1, editor: 2, owner: 3 });

// Space access (docs/conventions.md, "Access"). requireRole resolves to the space when the actor is a member with
// at least `role`; someone who is not a member gets 404 (the space might as well not exist), a member with a lower
// role gets 403.
function createAccess({ store }) {
  return {
    async requireRole(actor, spaceId, role) {
      const space = await store.getSpace(spaceId);
      const held = space && Object.prototype.hasOwnProperty.call(space.members, actor.id) ? space.members[actor.id] : null;
      if (!held || !RANK[held]) throw fail('not_found', 'no such space');
      if (RANK[held] < RANK[role]) throw fail('forbidden', `this needs the ${role} role in the space`);
      return space;
    },
  };
}

module.exports = { createAccess, RANK };
