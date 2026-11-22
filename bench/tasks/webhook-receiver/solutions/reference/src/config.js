'use strict';

function parsePort(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`invalid PORT: ${value}`);
  return port;
}

// loadConfig(env) builds the service configuration from an environment object.
// Production passes process.env; tests pass a plain object, so no test depends on the real environment.
function loadConfig(env) {
  return {
    host: env.HOST || '127.0.0.1',
    port: parsePort(env.PORT, 3000),
    // Shared HMAC key of the payment provider. Missing or empty means "not configured": the webhook refuses everything.
    paymentsWebhookSecret: env.PAYMENTS_WEBHOOK_SECRET ? env.PAYMENTS_WEBHOOK_SECRET : null,
  };
}

module.exports = { loadConfig };
