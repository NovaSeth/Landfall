'use strict';
const { GREENHOUSE_ID, READING_VALUE } = require('../schemas.js');

const routes = [
  {
    method: 'POST',
    path: '/greenhouses/:greenhouse/readings',
    auth: 'sensor',
    params: { greenhouse: GREENHOUSE_ID },
    body: { temp: READING_VALUE, humidity: READING_VALUE, co2: READING_VALUE, light: READING_VALUE, soil: READING_VALUE },
    handler: async ({ actor, input, services }) => ({ status: 201, body: await services.readings.record(actor, input.params.greenhouse, input.body) }),
  },
];

module.exports = { routes };
