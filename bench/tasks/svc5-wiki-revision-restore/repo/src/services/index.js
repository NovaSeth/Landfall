'use strict';
const { createAccess } = require('./access.js');
const { createAudit } = require('./audit.js');
const { createPageService } = require('./pages.js');

// Builds every service from the injected dependencies. Route handlers reach the services through ctx.services.
function createServices({ store, clock, logger }) {
  const access = createAccess({ store });
  const audit = createAudit({ store, clock, access });
  return {
    access,
    audit,
    pages: createPageService({ store, clock, logger, access, audit }),
  };
}

module.exports = { createServices };
