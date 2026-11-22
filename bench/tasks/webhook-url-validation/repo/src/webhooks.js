'use strict';

// Registration logic, independent of HTTP. Every function returns { status, body } for the server to send.

function registerWebhook(store, customerId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { status: 400, body: { error: 'expected a JSON object' } };
  }
  if (typeof input.url !== 'string' || input.url.trim() === '') {
    return { status: 400, body: { error: 'url is required' } };
  }
  const webhook = store.add(customerId, { url: input.url });
  return { status: 201, body: { webhook } };
}

function listWebhooks(store, customerId) {
  return { status: 200, body: { webhooks: store.list(customerId) } };
}

module.exports = { registerWebhook, listWebhooks };
