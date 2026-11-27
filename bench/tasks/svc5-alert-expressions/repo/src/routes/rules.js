'use strict';
const { GREENHOUSE_ID, RULE_ID, RULE_NAME, METRIC, OP, THRESHOLD } = require('../schemas.js');

const GH = { greenhouse: GREENHOUSE_ID };
const ONE = { greenhouse: GREENHOUSE_ID, id: RULE_ID };

const routes = [
  {
    method: 'POST',
    path: '/greenhouses/:greenhouse/rules',
    auth: 'grower',
    params: GH,
    body: { name: RULE_NAME, metric: METRIC, op: OP, value: THRESHOLD },
    handler: async ({ actor, input, services }) => ({ status: 201, body: await services.rules.create(actor, input.params.greenhouse, input.body) }),
  },
  {
    method: 'GET',
    path: '/greenhouses/:greenhouse/rules',
    auth: 'grower',
    params: GH,
    handler: async ({ actor, input, services }) => ({ body: { rules: await services.rules.list(actor, input.params.greenhouse) } }),
  },
  {
    method: 'GET',
    path: '/greenhouses/:greenhouse/rules/:id',
    auth: 'grower',
    params: ONE,
    handler: async ({ actor, input, services }) => ({ body: await services.rules.get(actor, input.params.greenhouse, input.params.id) }),
  },
  {
    method: 'PATCH',
    path: '/greenhouses/:greenhouse/rules/:id',
    auth: 'grower',
    params: ONE,
    body: {
      name: { ...RULE_NAME, optional: true },
      metric: { ...METRIC, optional: true },
      op: { ...OP, optional: true },
      value: { ...THRESHOLD, optional: true },
    },
    handler: async ({ actor, input, services }) => ({ body: await services.rules.update(actor, input.params.greenhouse, input.params.id, input.body) }),
  },
  {
    method: 'DELETE',
    path: '/greenhouses/:greenhouse/rules/:id',
    auth: 'grower',
    params: ONE,
    handler: async ({ actor, input, services }) => {
      await services.rules.remove(actor, input.params.greenhouse, input.params.id);
      return { status: 204 };
    },
  },
];

module.exports = { routes };
