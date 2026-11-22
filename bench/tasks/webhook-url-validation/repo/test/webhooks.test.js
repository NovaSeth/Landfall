'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { deliverEvent } = require('../src/deliver.js');

async function withServer(run) {
  const server = createServer({ store: createMemoryStore() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    await run({ base, post });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('registers a webhook and lists it for the customer only', async () => {
  await withServer(async ({ base, post }) => {
    const res = await post('/customers/acme/webhooks', { url: 'https://hooks.acme.example/invoices' });
    assert.strictEqual(res.status, 201);
    const { webhook } = await res.json();
    assert.strictEqual(webhook.url, 'https://hooks.acme.example/invoices');
    const acme = await (await fetch(`${base}/customers/acme/webhooks`)).json();
    assert.deepStrictEqual(acme.webhooks, [webhook]);
    const globex = await (await fetch(`${base}/customers/globex/webhooks`)).json();
    assert.deepStrictEqual(globex.webhooks, []);
  });
});

test('400 for a missing url or a body that is not JSON', async () => {
  await withServer(async ({ base, post }) => {
    assert.strictEqual((await post('/customers/acme/webhooks', {})).status, 400);
    assert.strictEqual((await post('/customers/acme/webhooks', { url: 42 })).status, 400);
    assert.strictEqual((await post('/customers/acme/webhooks', 'not json')).status, 400);
    const list = await (await fetch(`${base}/customers/acme/webhooks`)).json();
    assert.deepStrictEqual(list.webhooks, []);
  });
});

test('deliverEvent POSTs the event as JSON to the webhook URL', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { status: 204 };
  };
  const out = await deliverEvent({ id: 'wh_1', url: 'https://hooks.acme.example/invoices' }, { type: 'invoice.paid', id: 'FV-1' }, { fetch: fakeFetch });
  assert.deepStrictEqual(out, { delivered: true, status: 204 });
  assert.strictEqual(calls[0].url, 'https://hooks.acme.example/invoices');
  assert.strictEqual(calls[0].init.method, 'POST');
  assert.deepStrictEqual(JSON.parse(calls[0].init.body), { type: 'invoice.paid', id: 'FV-1' });
});
