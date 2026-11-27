'use strict';

// The route table: every module in src/routes/ is listed here (docs/conventions.md, "Layout").
const routes = [
  ...require('./health.js').routes,
  ...require('./pages.js').routes,
  ...require('./revisions.js').routes,
  ...require('./audit.js').routes,
  ...require('./restore.js').routes,
];

module.exports = { routes };
