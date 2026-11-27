'use strict';

// The route table: every module in src/routes/ is listed here (docs/conventions.md, "Layout").
const routes = [
  ...require('./health.js').routes,
  ...require('./classes.js').routes,
  ...require('./bookings.js').routes,
];

module.exports = { routes };
