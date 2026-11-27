'use strict';
const { fail } = require('../errors.js');

// Greenhouse access (docs/conventions.md, "Access").
function createAccess({ store }) {
  return {
    // The greenhouse when the actor is one of its growers; 404 otherwise, as if it did not exist.
    async growerOf(actor, greenhouseId) {
      const greenhouse = await store.getGreenhouse(greenhouseId);
      if (!greenhouse || !greenhouse.growers.includes(actor.id)) throw fail('not_found', 'no such greenhouse');
      return greenhouse;
    },
    // The greenhouse when the sensor key belongs to it; 403 otherwise.
    async sensorOf(actor, greenhouseId) {
      const greenhouse = actor.greenhouse === greenhouseId ? await store.getGreenhouse(greenhouseId) : null;
      if (!greenhouse) throw fail('forbidden', 'this sensor belongs to another greenhouse');
      return greenhouse;
    },
  };
}

module.exports = { createAccess };
