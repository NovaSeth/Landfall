'use strict';

// Validator rules shared by the route modules (src/validate.js describes the rule format).
const CLASS_ID = { type: 'string', pattern: /^c-[a-z0-9-]{1,40}$/ };

module.exports = { CLASS_ID };
