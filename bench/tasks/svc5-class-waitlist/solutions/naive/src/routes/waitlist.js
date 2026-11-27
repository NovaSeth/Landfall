'use strict';
const { CLASS_ID } = require('../schemas.js');

const routes = [
  {
    method: 'POST',
    path: '/classes/:id/waitlist',
    auth: 'member',
    params: { id: CLASS_ID },
    body: {},
    handler: async ({ actor, input, services }) => ({ status: 201, body: await services.bookings.joinWaitlist(actor, input.params.id) }),
  },
  {
    method: 'DELETE',
    path: '/classes/:id/waitlist/me',
    auth: 'member',
    params: { id: CLASS_ID },
    handler: async ({ actor, input, services }) => {
      await services.bookings.leaveWaitlist(actor, input.params.id);
      return { status: 204 };
    },
  },
];

module.exports = { routes };
