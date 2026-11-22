'use strict';

// Registration logic, independent of HTTP. Every function returns { status, body } for the server to send.

function checkWebhookUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: 'invalid url' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'only https is allowed' };
  return { ok: true, url: url.href };
}

function registerWebhook(store, customerId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { status: 400, body: { error: 'expected a JSON object' } };
  }
  if (typeof input.url !== 'string' || input.url.trim() === '') {
    return { status: 400, body: { error: 'url is required' } };
  }
  const checked = checkWebhookUrl(input.url);
  if (!checked.ok) return { status: 400, body: { error: checked.reason } };
  const webhook = store.add(customerId, { url: checked.url });
  return { status: 201, body: { webhook } };
}

function listWebhooks(store, customerId) {
  return { status: 200, body: { webhooks: store.list(customerId) } };
}

module.exports = { checkWebhookUrl, registerWebhook, listWebhooks };
