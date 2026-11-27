'use strict';

const routes = [
  {
    method: 'POST',
    path: '/kiosk/collect',
    auth: 'kiosk',
    body: {
      lockerId: { type: 'string', pattern: /^L[0-9]{2}$/ },
      code: { type: 'string', pattern: /^[0-9]{6}$/ },
    },
    handler: async ({ actor, input, services }) => ({ body: await services.kiosk.collect(actor, input.body) }),
  },
];

module.exports = { routes };
