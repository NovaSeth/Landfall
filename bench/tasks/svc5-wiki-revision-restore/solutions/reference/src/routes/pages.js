'use strict';
const { PAGE_PARAMS, REVISION_ID } = require('../schemas.js');

const routes = [
  {
    method: 'GET',
    path: '/spaces/:space/pages/:page',
    auth: 'user',
    params: PAGE_PARAMS,
    handler: async ({ actor, input, services }) => {
      const { view, etag } = await services.pages.read(actor, input.params.space, input.params.page);
      return { body: view, headers: { etag } };
    },
  },
  {
    method: 'PUT',
    path: '/spaces/:space/pages/:page',
    auth: 'user',
    params: PAGE_PARAMS,
    body: {
      title: { type: 'string', min: 1, max: 200 },
      body: { type: 'string', max: 100000 },
    },
    handler: async ({ actor, input, ifMatch, services }) => {
      const { created, view, etag } = await services.pages.save(actor, input.params.space, input.params.page, input.body, ifMatch);
      return { status: created ? 201 : 200, body: view, headers: { etag } };
    },
  },
  {
    method: 'POST',
    path: '/spaces/:space/pages/:page/restore',
    auth: 'user',
    params: PAGE_PARAMS,
    body: { revisionId: REVISION_ID },
    handler: async ({ actor, input, ifMatch, services }) => {
      const { view, etag } = await services.pages.restore(actor, input.params.space, input.params.page, input.body.revisionId, ifMatch);
      return { body: view, headers: { etag } };
    },
  },
];

module.exports = { routes };
