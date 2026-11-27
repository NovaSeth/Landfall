'use strict';
const { createBookingService } = require('./bookings.js');

// Builds every service from the injected dependencies. Route handlers reach the services through ctx.services.
function createServices({ store, clock, notifier, logger }) {
  return {
    bookings: createBookingService({ store, clock, notifier, logger }),
  };
}

module.exports = { createServices };
