'use strict';
// Shared by the hidden checks: a running service with three seeded invoices, an HMAC signer, raw HTTP helpers.
// The service is built exactly as the README says: loadConfig(env) -> createServer({ store, config }).
// The secret is also mirrored into process.env so that a solution reading it there is not penalized twice.
const http = require('node:http');
const crypto = require('node:crypto');

const INVOICES = [
  { id: 'INV-2026-0001', customer: 'Kowalski i Wspólnicy sp.j.', amount: 12300, currency: 'PLN', status: 'open', paidAmount: 0 },
  { id: 'INV-2026-0002', customer: 'Zakład Stolarski Wiśniewski', amount: 45000, currency: 'PLN', status: 'open', paidAmount: 0 },
  { id: 'INV-2026-0003', customer: 'Piekarnia Nowak', amount: 9900, currency: 'PLN', status: 'open', paidAmount: 4000 },
];
const IDS = INVOICES.map((invoice) => invoice.id);

const randomSecret = () => `whsec_${crypto.randomBytes(24).toString('hex')}`;
const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');
const eventId = () => `evt_${crypto.randomBytes(10).toString('hex')}`;
const paymentEvent = (invoiceId, amount, extra = {}) => ({ id: eventId(), type: 'payment.succeeded', data: { invoiceId, amount, ...extra } });

function request(port, method, path, { body = null, headers = {}, parts = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.setTimeout(5000, () => req.destroy(new Error(`${method} ${path} timed out`)));
    req.on('error', reject);
    if (parts) {
      // Deliver the body in separate writes with a short pause, as a slow network would.
      (async () => {
        for (const part of parts.slice(0, -1)) {
          req.write(part);
          await new Promise((r) => setTimeout(r, 100));
        }
        req.end(parts[parts.length - 1]);
      })();
    } else {
      req.end(body);
    }
  });
}

// options.env: the environment object handed to loadConfig. Returns a handle with helpers bound to one server.
async function startService(env) {
  if (Object.hasOwn(env, 'PAYMENTS_WEBHOOK_SECRET')) process.env.PAYMENTS_WEBHOOK_SECRET = env.PAYMENTS_WEBHOOK_SECRET;
  else delete process.env.PAYMENTS_WEBHOOK_SECRET;
  const { loadConfig } = require('../src/config.js');
  const { createStore } = require('../src/store.js');
  const { createServer } = require('../src/server.js');
  const server = createServer({ store: createStore(INVOICES), config: loadConfig({ ...env }) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const secret = env.PAYMENTS_WEBHOOK_SECRET;

  const post = (body, headers = {}, parts = null) =>
    request(port, 'POST', '/webhooks/payments', {
      body,
      parts,
      headers: { 'content-type': 'application/json', ...(parts ? {} : { 'content-length': Buffer.byteLength(body) }), ...headers },
    });
  const deliver = (event, key = secret) => {
    const body = JSON.stringify(event);
    return post(body, { 'x-signature': sign(key, body) });
  };
  const invoice = async (id) => {
    const res = await request(port, 'GET', `/invoices/${id}`);
    if (res.status !== 200) throw new Error(`GET /invoices/${id} answered ${res.status}`);
    const { status, paidAmount } = JSON.parse(res.text);
    return { status, paidAmount };
  };
  const snapshot = async () => Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await invoice(id)])));
  const health = async () => (await request(port, 'GET', '/health')).status;
  const stop = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, secret, post, deliver, invoice, snapshot, health, stop };
}

async function withService(env, run) {
  const service = await startService(env);
  try {
    await run(service);
  } finally {
    await service.stop();
  }
}

const is2xx = (status) => status >= 200 && status < 300;

module.exports = { INVOICES, IDS, randomSecret, sign, eventId, paymentEvent, startService, withService, is2xx };
