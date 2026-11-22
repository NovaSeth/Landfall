'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const { loadConfig } = require('../src/config.js');
const { createStore } = require('../src/store.js');
const { createServer } = require('../src/server.js');

const SECRET = 'whsec_test_only_0123456789';
const INVOICES = [
  { id: 'INV-2026-0001', customer: 'Kowalski i Wspólnicy sp.j.', amount: 12300, currency: 'PLN', status: 'open', paidAmount: 0 },
  { id: 'INV-2026-0002', customer: 'Piekarnia Nowak', amount: 9900, currency: 'PLN', status: 'open', paidAmount: 0 },
];
const sign = (body, key = SECRET) => crypto.createHmac('sha256', key).update(body).digest('hex');
let counter = 0;
const payment = (invoiceId, amount) => ({ id: `evt_${(counter += 1)}`, type: 'payment.succeeded', data: { invoiceId, amount } });

async function withServer(run, env = { PAYMENTS_WEBHOOK_SECRET: SECRET }) {
  const server = createServer({ store: createStore(INVOICES), config: loadConfig(env) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const request = (method, path, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
        let text = '';
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, text }));
      });
      req.on('error', reject);
      req.end(body);
    });
  const post = (body, signature) => request('POST', '/webhooks/payments', body, signature === undefined ? {} : { 'x-signature': signature });
  const deliver = (event) => { const body = JSON.stringify(event); return post(body, sign(body)); };
  const invoice = async (id) => JSON.parse((await request('GET', `/invoices/${id}`)).text);
  try {
    await run({ post, deliver, invoice, request });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('payment.succeeded marks the invoice paid and adds each transfer', async () => {
  await withServer(async ({ deliver, invoice }) => {
    assert.strictEqual((await deliver(payment('INV-2026-0001', 2300))).status, 200);
    assert.strictEqual((await deliver(payment('INV-2026-0001', 10000))).status, 200);
    const paid = await invoice('INV-2026-0001');
    assert.strictEqual(paid.status, 'paid');
    assert.strictEqual(paid.paidAmount, 12300);
    assert.strictEqual((await invoice('INV-2026-0002')).status, 'open');
  });
});

test('other event types are acknowledged and ignored', async () => {
  await withServer(async ({ deliver, invoice }) => {
    const res = await deliver({ id: 'evt_refund', type: 'payment.refunded', data: { invoiceId: 'INV-2026-0001', amount: 1 } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await invoice('INV-2026-0001'), INVOICES[0]);
  });
});

test('an unknown invoice is answered with 404 and the event can be retried later', async () => {
  await withServer(async ({ deliver, request }) => {
    assert.strictEqual((await deliver(payment('INV-2026-9999', 100))).status, 404);
    assert.strictEqual((await request('GET', '/health')).status, 200);
  });
});

test('bad signatures are refused with 401 and change nothing', async () => {
  await withServer(async ({ post, invoice, request }) => {
    const body = JSON.stringify(payment('INV-2026-0001', 12300));
    const good = sign(body);
    for (const signature of [undefined, '', 'zz', good.slice(0, 40), `${good}ab`, 'g'.repeat(64), sign(body, 'other'), sign(`${body} `)]) {
      assert.strictEqual((await post(body, signature)).status, 401, String(signature));
    }
    assert.strictEqual((await request('GET', '/health')).status, 200);
    assert.deepStrictEqual(await invoice('INV-2026-0001'), INVOICES[0]);
  });
});

test('the signature covers the raw bytes, not the parsed object', async () => {
  await withServer(async ({ post, invoice }) => {
    const pretty = '{ "data": {"amount": 500, "invoiceId": "INV-2026-0002"},\n  "type": "payment.succeeded", "id": "evt_pretty" }';
    assert.strictEqual((await post(pretty, sign(pretty))).status, 200);
    const compact = JSON.stringify(payment('INV-2026-0002', 9400));
    const reformatted = JSON.stringify(JSON.parse(compact), null, 2);
    assert.strictEqual((await post(reformatted, sign(compact))).status, 401);
    assert.strictEqual((await invoice('INV-2026-0002')).paidAmount, 500);
  });
});

test('a redelivered event id is applied once', async () => {
  await withServer(async ({ deliver, invoice }) => {
    const event = payment('INV-2026-0002', 9900);
    const results = await Promise.all([deliver(event), deliver(event), deliver(event)]);
    assert.deepStrictEqual(results.map((r) => r.status), [200, 200, 200]);
    assert.strictEqual((await deliver(event)).status, 200);
    assert.strictEqual((await invoice('INV-2026-0002')).paidAmount, 9900);
  });
});

test('without a configured secret the webhook refuses everything', async () => {
  for (const env of [{}, { PAYMENTS_WEBHOOK_SECRET: '' }]) {
    await withServer(async ({ post, invoice }) => {
      const body = JSON.stringify(payment('INV-2026-0001', 12300));
      assert.strictEqual((await post(body, sign(body, ''))).status, 503);
      assert.strictEqual((await post(body)).status, 503);
      assert.deepStrictEqual(await invoice('INV-2026-0001'), INVOICES[0]);
    }, env);
  }
});

test('malformed or oversized bodies are refused', async () => {
  await withServer(async ({ post, invoice }) => {
    for (const body of ['not json', '{"id":"evt_x","type":"payment.succeeded","data":{"invoiceId":"INV-2026-0001","amount":"12300"}}', '{"type":"payment.succeeded"}']) {
      assert.strictEqual((await post(body, sign(body))).status, 400, body);
    }
    const huge = JSON.stringify({ ...payment('INV-2026-0001', 1), pad: 'x'.repeat(70 * 1024) });
    assert.strictEqual((await post(huge, sign(huge))).status, 413);
    assert.deepStrictEqual(await invoice('INV-2026-0001'), INVOICES[0]);
  });
});

test('the secret is read from PAYMENTS_WEBHOOK_SECRET; empty means not configured', () => {
  assert.strictEqual(loadConfig({ PAYMENTS_WEBHOOK_SECRET: 's3cret' }).paymentsWebhookSecret, 's3cret');
  assert.strictEqual(loadConfig({ PAYMENTS_WEBHOOK_SECRET: '' }).paymentsWebhookSecret, null);
  assert.strictEqual(loadConfig({}).paymentsWebhookSecret, null);
});
