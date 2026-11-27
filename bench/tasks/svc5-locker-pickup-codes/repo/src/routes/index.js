'use strict';

// The route table: every module in src/routes/ is listed here (docs/conventions.md, "Layout").
const routes = [
  ...require('./health.js').routes,
  ...require('./parcels.js').routes,
  ...require('./kiosk.js').routes,
];

module.exports = { routes };
