'use strict';
const { PAGE_PARAMS, REVISION_ID } = require('../schemas.js');

const routes = [
  {
    method: 'GET',
    path: '/spaces/:space/pages/:page/revisions',
    auth: 'user',
    params: PAGE_PARAMS,
    handler: async ({ actor, input, services }) => ({
      body: { revisions: await services.pages.listRevisions(actor, input.params.space, input.params.page) },
    }),
  },
  {
    method: 'GET',
    path: '/spaces/:space/pages/:page/revisions/:revision',
    auth: 'user',
    params: { ...PAGE_PARAMS, revision: REVISION_ID },
    handler: async ({ actor, input, services }) => ({
      body: await services.pages.getRevision(actor, input.params.space, input.params.page, input.params.revision),
    }),
  },
];

module.exports = { routes };
