'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createService } = require('../src/service.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { isPublicAddress } = require('../src/addresses.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

async function withService(run, { answer = () => ({ status: 200, headers: {}, body: Buffer.from('ok') }), dns = {} } = {}) {
  let now = NOW;
  const sent = [];
  const apiKeys = createApiKeys();
  const key = apiKeys.issue('anna', 'acme');
  const other = apiKeys.issue('ben', 'globex');
  const service = createService({
    store: createStore(),
    apiKeys,
    clock: { now: () => now },
    sendRequest: async (url, options) => {
      sent.push({ url, options });
      return answer(url, options);
    },
    resolve: async (host) => dns[host] ?? ['93.184.216.34'],
  });
  await new Promise((resolve) => service.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${service.server.address().port}`;
  const call = async (method, path, body, as = key) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${as}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({ call, service, sent, other, advance: (ms) => { now += ms; } });
  } finally {
    await new Promise((resolve) => service.server.close(resolve));
  }
}

test('endpoints are created, scoped to the tenant, and never show the secret again', async () => {
  await withService(async ({ call, other }) => {
    const created = await call('POST', '/endpoints', { url: 'https://hooks.example.com/in', events: ['invoice.paid'] });
    assert.strictEqual(created.status, 201);
    assert.match(created.json.secret, /^whsec_[A-Za-z0-9+/]{43}=$/);
    const read = await call('GET', `/endpoints/${created.json.id}`);
    assert.strictEqual(read.status, 200);
    assert.strictEqual(read.json.secret, undefined);
    assert.strictEqual((await call('GET', `/endpoints/${created.json.id}`, undefined, other)).status, 404);
    const patched = await call('PATCH', `/endpoints/${created.json.id}`, { description: 'x', secret: 'whsec_mine', tenantId: 'globex' });
    assert.strictEqual(patched.status, 200);
    assert.deepStrictEqual((await call('GET', '/endpoints', undefined, other)).json.endpoints, []);
    for (const body of [{ url: 'http://hooks.example.com/', events: ['*'] }, { url: 'https://127.0.0.1/', events: ['*'] }, { url: 'https://hooks.example.com/', events: [] }]) {
      assert.strictEqual((await call('POST', '/endpoints', body)).status, 400, JSON.stringify(body));
    }
  });
});

test('deliveries are signed, retried on schedule and logged', async () => {
  let status = 500;
  await withService(async ({ call, service, sent, advance }) => {
    const { json: ep } = await call('POST', '/endpoints', { url: 'https://hooks.example.com/in', events: ['*'] });
    await service.emit('acme', 'invoice.paid', { id: 'inv_1' });
    await service.runDue();
    assert.strictEqual(sent.length, 1);
    const { headers, body } = sent[0].options;
    const key = Buffer.from(ep.secret.slice(6), 'base64');
    const expected = crypto.createHmac('sha256', key).update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`).digest('base64');
    assert.strictEqual(headers['webhook-signature'], `v1,${expected}`);
    assert.strictEqual(sent[0].options.redirect, 'manual');
    assert.ok(sent[0].options.timeoutMs > 0 && sent[0].options.maxBytes > 0);

    advance(59_000);
    await service.runDue();
    assert.strictEqual(sent.length, 1);
    status = 200;
    advance(1000);
    await service.runDue();
    assert.strictEqual(sent.length, 2);
    const log = await call('GET', `/endpoints/${ep.id}/deliveries`);
    assert.deepStrictEqual(log.json.deliveries[0].attempts.map((a) => a.status), [500, 200]);
    assert.strictEqual(log.json.deliveries[0].state, 'delivered');
  }, { answer: () => ({ status, headers: {}, body: Buffer.from('answer') }) });
});

test('overlapping runs send a delivery once', async () => {
  await withService(async ({ call, service, sent }) => {
    await call('POST', '/endpoints', { url: 'https://hooks.example.com/in', events: ['*'] });
    for (let i = 0; i < 5; i += 1) await service.emit('acme', 'customer.created', { i });
    await Promise.all([service.runDue(), service.runDue(), service.runDue()]);
    assert.strictEqual(sent.length, 5);
  });
});

test('a name that resolves to an internal address gets no request', async () => {
  await withService(async ({ call, service, sent }) => {
    const created = await call('POST', '/endpoints', { url: 'https://inside.example.com/in', events: ['*'] });
    assert.strictEqual(created.status, 201);
    await service.emit('acme', 'invoice.voided', {});
    await service.runDue();
    assert.strictEqual(sent.length, 0);
    const log = await call('GET', `/endpoints/${created.json.id}/deliveries`);
    assert.deepStrictEqual(log.json.deliveries[0].attempts.map((a) => a.status), [null]);
  }, { dns: { 'inside.example.com': ['10.1.2.3'] } });
});

test('public and internal addresses', () => {
  for (const ip of ['93.184.216.34', '2606:2800:220:1::248', '::ffff:93.184.216.34']) assert.ok(isPublicAddress(ip), ip);
  for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', 'nonsense']) {
    assert.ok(!isPublicAddress(ip), ip);
  }
});
