'use strict';
const { PAGE_PARAMS, REVISION_ID } = require('../schemas.js');

const routes = [
  {
    method: 'POST',
    path: '/spaces/:space/pages/:page/restore',
    auth: 'user',
    params: PAGE_PARAMS,
    body: { revisionId: REVISION_ID },
    handler: async ({ actor, input, services }) => ({
      body: await services.pages.restore(actor, input.params.space, input.params.page, input.body.revisionId),
    }),
  },
];

module.exports = { routes };
