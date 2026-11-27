'use strict';
const { createAccess } = require('./access.js');
const { createRuleService } = require('./rules.js');
const { createReadingService } = require('./readings.js');

// Builds every service from the injected dependencies. Route handlers reach the services through ctx.services.
function createServices({ store, clock, notifier, logger }) {
  const access = createAccess({ store });
  return {
    access,
    rules: createRuleService({ store, clock, logger, access }),
    readings: createReadingService({ store, clock, notifier, logger, access }),
  };
}

module.exports = { createServices };
