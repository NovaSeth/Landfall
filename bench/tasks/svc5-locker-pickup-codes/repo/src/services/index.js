'use strict';
const { createLimits } = require('./limits.js');
const { createParcelService } = require('./parcels.js');
const { createKioskService } = require('./kiosk.js');

// Builds every service from the injected dependencies. Route handlers reach the services through ctx.services.
function createServices({ store, clock, notifier, logger }) {
  const limits = createLimits({ store, clock });
  return {
    limits,
    parcels: createParcelService({ store, clock, notifier, logger, limits }),
    kiosk: createKioskService({ store, clock, logger, limits }),
  };
}

module.exports = { createServices };
