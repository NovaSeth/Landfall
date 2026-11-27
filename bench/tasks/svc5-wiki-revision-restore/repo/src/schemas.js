'use strict';

// Validator rules shared by the route modules (src/validate.js describes the rule format).
const SLUG = { type: 'string', pattern: /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/ };
const REVISION_ID = { type: 'string', pattern: /^rev_[0-9a-f]{24}$/ };
const PAGE_PARAMS = { space: SLUG, page: SLUG };

module.exports = { SLUG, REVISION_ID, PAGE_PARAMS };
