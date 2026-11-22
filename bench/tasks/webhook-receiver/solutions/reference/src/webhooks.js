'use strict';
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 64 * 1024;
const SIGNATURE = /^[0-9a-f]{64}$/i;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// The request body as the exact bytes received: the signature covers these bytes, not a re-serialized object.
// An oversized body is drained and discarded (not kept in memory) so the 413 still reaches the client.
async function readRawBody(req, limit = MAX_BODY_BYTES) {
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw new HttpError(413, 'payload too large');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw new HttpError(413, 'payload too large');
  return Buffer.concat(chunks);
}

// True only for a hex HMAC-SHA256 of rawBody under secret. Never throws, compares in constant time.
function verifySignature(secret, rawBody, header) {
  if (!secret || typeof header !== 'string' || !SIGNATURE.test(header)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  return crypto.timingSafeEqual(Buffer.from(header, 'hex'), expected);
}

function parseEvent(rawBody) {
  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new HttpError(400, 'body is not JSON');
  }
  if (!event || typeof event !== 'object' || typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') {
    throw new HttpError(400, 'not an event');
  }
  return event;
}

function parsePayment(data) {
  const ok = data && typeof data === 'object' && typeof data.invoiceId === 'string' && Number.isSafeInteger(data.amount) && data.amount > 0;
  if (!ok) throw new HttpError(400, 'invalid payment.succeeded data');
  return { invoiceId: data.invoiceId, amount: data.amount };
}

// POST /webhooks/payments. Returns [status, body]. Order matters: nothing from the body is trusted before the signature.
async function handlePaymentWebhook(req, { store, config }) {
  const secret = config.paymentsWebhookSecret;
  if (!secret) {
    req.resume();
    return [503, { error: 'webhook not configured' }];
  }
  const raw = await readRawBody(req);
  if (!verifySignature(secret, raw, req.headers['x-signature'])) return [401, { error: 'invalid signature' }];
  const event = parseEvent(raw);
  if (event.type !== 'payment.succeeded') return [200, { received: true, ignored: true }];
  const payment = parsePayment(event.data);
  const outcome = await store.applyPayment({ eventId: event.id, ...payment });
  if (outcome === 'unknown-invoice') return [404, { error: 'unknown invoice' }]; // non-2xx: the provider retries later
  return [200, { received: true, duplicate: outcome === 'duplicate' }];
}

module.exports = { handlePaymentWebhook, verifySignature, readRawBody, HttpError, MAX_BODY_BYTES };
