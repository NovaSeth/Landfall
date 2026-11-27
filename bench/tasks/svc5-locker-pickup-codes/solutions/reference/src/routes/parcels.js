'use strict';

const PARCEL_ID = { type: 'string', pattern: /^p_[0-9a-f]{16}$/ };

const routes = [
  {
    method: 'POST',
    path: '/parcels',
    auth: 'courier',
    body: {
      residentId: { type: 'string', pattern: /^r-[a-z0-9-]{1,40}$/ },
      lockerId: { type: 'string', pattern: /^L[0-9]{2}$/ },
      carrier: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9 .&-]{0,39}$/ },
    },
    handler: async ({ actor, input, services }) => ({ status: 201, body: await services.parcels.deposit(actor, input.body) }),
  },
  {
    method: 'GET',
    path: '/parcels',
    auth: 'resident',
    handler: async ({ actor, services }) => ({ body: { parcels: await services.parcels.listMine(actor) } }),
  },
  {
    method: 'GET',
    path: '/parcels/:id',
    auth: 'resident',
    params: { id: PARCEL_ID },
    handler: async ({ actor, input, services }) => ({ body: await services.parcels.getMine(actor, input.params.id) }),
  },
  {
    method: 'POST',
    path: '/parcels/:id/new-code',
    auth: 'resident',
    params: { id: PARCEL_ID },
    body: {},
    handler: async ({ actor, input, services }) => ({ body: await services.parcels.newCode(actor, input.params.id) }),
  },
];

module.exports = { routes, PARCEL_ID };
