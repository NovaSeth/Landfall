'use strict';
const { SLUG } = require('../schemas.js');

const routes = [
  {
    method: 'GET',
    path: '/spaces/:space/audit',
    auth: 'user',
    params: { space: SLUG },
    handler: async ({ actor, input, services }) => ({ body: { entries: await services.audit.list(actor, input.params.space) } }),
  },
];

module.exports = { routes };
