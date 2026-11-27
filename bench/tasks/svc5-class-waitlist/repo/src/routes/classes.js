'use strict';
const { CLASS_ID } = require('../schemas.js');

const routes = [
  {
    method: 'GET',
    path: '/classes',
    auth: 'public',
    handler: async ({ services }) => ({ body: { classes: await services.bookings.list() } }),
  },
  {
    method: 'GET',
    path: '/classes/:id',
    auth: 'member',
    params: { id: CLASS_ID },
    handler: async ({ actor, input, services }) => ({ body: await services.bookings.get(actor, input.params.id) }),
  },
  {
    method: 'GET',
    path: '/classes/:id/roster',
    auth: 'instructor',
    params: { id: CLASS_ID },
    handler: async ({ actor, input, services }) => ({ body: await services.bookings.roster(actor, input.params.id) }),
  },
];

module.exports = { routes };
