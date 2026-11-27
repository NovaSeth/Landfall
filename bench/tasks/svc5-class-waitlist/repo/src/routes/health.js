'use strict';

const routes = [
  {
    method: 'GET',
    path: '/health',
    auth: 'public',
    handler: async () => ({ body: { ok: true } }),
  },
];

module.exports = { routes };
