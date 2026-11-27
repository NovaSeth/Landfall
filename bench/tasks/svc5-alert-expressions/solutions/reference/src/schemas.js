'use strict';
const { METRICS, OPS } = require('./services/conditions.js');

// Validator rules shared by the route modules (src/validate.js describes the rule format).
const GREENHOUSE_ID = { type: 'string', pattern: /^[a-z0-9][a-z0-9-]{0,39}$/ };
const RULE_ID = { type: 'string', pattern: /^rule_[0-9a-f]{16}$/ };
const RULE_NAME = { type: 'string', min: 1, max: 80 };
const METRIC = { type: 'enum', values: METRICS };
const OP = { type: 'enum', values: OPS };
const THRESHOLD = { type: 'number', min: -1e6, max: 1e6 };
const READING_VALUE = { type: 'number', min: -1e6, max: 1e6, optional: true };
// The grammar is checked by parseExpression() in src/services/expressions.js; here only the type and length.
const EXPRESSION = { type: 'string', min: 1, max: 500 };

module.exports = { GREENHOUSE_ID, RULE_ID, RULE_NAME, METRIC, OP, THRESHOLD, READING_VALUE, EXPRESSION };
