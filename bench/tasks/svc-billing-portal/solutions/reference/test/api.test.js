'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createMemoryStore } = require('../src/store.js');
const { createTenants } = require('../src/tenants.js');

const SECRET = 'whsec_test';
const line = (description, quantity, unitPrice, vatRate = 23) => ({ description, quantity, unitPrice, vatRate });

async function withApp(run, { webhookSecret = SECRET, instances = 1 } = {}) {
  const store = createMemoryStore({ latencyMs: 1 });
  const tenants = createTenants([
    { id: 't-acme', name: 'Acme sp. z o.o.', apiKey: 'acme-key' },
    { id: 't-globex', name: 'Globex S.A.', apiKey: 'globex-key' },
  ]);
  let now = Date.UTC(2026, 10, 30, 12);
  const servers = [];
  for (let i = 0; i < instances; i += 1) {
    const server = createServer({ store, tenants, clock: { now: () => now }, config: { webhookSecret } });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
  }
  const bases = servers.map((s) => `http://127.0.0.1:${s.address().port}`);
  const call = async (key, method, path, body, { instance = 0, headers = {} } = {}) => {
    const res = await fetch(`${bases[instance % bases.length]}${path}`, {
      method,
      headers: { ...(key ? { 'x-api-key': key } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, type: res.headers.get('content-type'), text, json };
  };
  const acme = (method, path, body, opts) => call('acme-key', method, path, body, opts);
  const globex = (method, path, body, opts) => call('globex-key', method, path, body, opts);
  const hook = (raw, signature, opts = {}) => call(null, 'POST', '/webhooks/payments', raw, { ...opts, headers: signature === undefined ? {} : { 'x-signature': signature } });
  try {
    await run({ acme, globex, call, hook, setNow: (ms) => { now = ms; } });
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

const sign = (raw, secret = SECRET) => crypto.createHmac('sha256', secret).update(raw).digest('hex');

test('customers and invoices are per tenant', async () => {
  await withApp(async ({ acme, globex, call }) => {
    assert.strictEqual((await call(null, 'GET', '/customers')).status, 401);
    const c = (await acme('POST', '/customers', { name: 'Kowalski' })).json;
    assert.deepStrictEqual((await acme('GET', '/customers')).json.customers, [c]);
    assert.deepStrictEqual((await globex('GET', '/customers')).json.customers, []);
    const inv = await acme('POST', '/invoices', { customerId: c.id, lines: [line('Hosting', '1', '100.00'), line('Discount', '1', '-10.00')] });
    assert.strictEqual(inv.status, 201);
    assert.strictEqual(inv.json.number, 'INV/1/11/2026');
    assert.deepStrictEqual(inv.json.totals, { net: '90.00', vat: '20.70', gross: '110.70' });
    assert.strictEqual((await globex('POST', '/invoices', { customerId: c.id, lines: [line('x', '1', '1.00')] })).status, 422);
    for (const path of [`/invoices/${inv.json.id}`, `/invoices/${inv.json.id}/html`]) assert.strictEqual((await globex('GET', path)).status, 404);
    assert.ok(!(await globex('GET', '/invoices/export.csv')).text.includes('Kowalski'));
    assert.strictEqual((await acme('GET', `/invoices/${inv.json.id}`)).json.number, 'INV/1/11/2026');
  });
});

test('invalid invoices are refused without consuming a number', async () => {
  await withApp(async ({ acme }) => {
    const c = (await acme('POST', '/customers', { name: 'Kowalski' })).json;
    for (const lines of [[], [line('x', '-1', '1.00')], [line('x', '1e3', '1.00')], [line('x', '1', '1.001')], [line('x', '1', '1.00', 7)], Array(101).fill(line('x', '1', '1.00'))]) {
      assert.strictEqual((await acme('POST', '/invoices', { customerId: c.id, lines })).status, 400, JSON.stringify(lines).slice(0, 60));
    }
    assert.strictEqual((await acme('POST', '/invoices', { customerId: c.id, paymentUrl: 'javascript:alert(1)', lines: [line('x', '1', '1.00')] })).status, 400);
    assert.strictEqual((await acme('POST', '/invoices', { customerId: c.id, lines: [line('x', '1', '1.00')] })).json.number, 'INV/1/11/2026');
  });
});

test('concurrent invoices across instances get consecutive numbers; months restart at 1', async () => {
  await withApp(async ({ acme, setNow }) => {
    const c = (await acme('POST', '/customers', { name: 'Kowalski' })).json;
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => acme('POST', '/invoices', { customerId: c.id, lines: [line(`#${i}`, '1', '1.00')] }, { instance: i })));
    assert.deepStrictEqual(results.map((r) => r.json.number).sort(), Array.from({ length: 30 }, (_, i) => `INV/${i + 1}/11/2026`).sort());
    setNow(Date.UTC(2026, 11, 1));
    assert.strictEqual((await acme('POST', '/invoices', { customerId: c.id, lines: [line('x', '1', '1.00')] })).json.number, 'INV/1/12/2026');
  }, { instances: 3 });
});

test('the printable invoice escapes data and links only to http(s)', async () => {
  await withApp(async ({ acme }) => {
    const c = (await acme('POST', '/customers', { name: '<img src=x onerror=alert(1)>' })).json;
    const inv = (await acme('POST', '/invoices', { customerId: c.id, paymentUrl: 'https://pay.example.com/c/1', lines: [line('<script>alert(2)</script>', '1', '1.00')] })).json;
    const page = await acme('GET', `/invoices/${inv.id}/html`);
    assert.match(page.type, /^text\/html; charset=utf-8/);
    assert.ok(!page.text.includes('<img src=x') && !page.text.includes('<script>alert'));
    assert.ok(page.text.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(page.text.includes('href="https://pay.example.com/c/1"'));
  });
});

test('the export follows RFC 4180 and neutralizes formulas', async () => {
  await withApp(async ({ acme }) => {
    for (const name of ['Kowalski, "Syn"', '=HYPERLINK("http://x")']) {
      const c = (await acme('POST', '/customers', { name })).json;
      await acme('POST', '/invoices', { customerId: c.id, lines: [line('x', '1', '10.00')] });
    }
    const csv = await acme('GET', '/invoices/export.csv');
    assert.match(csv.type, /^text\/csv/);
    assert.strictEqual(csv.text, [
      'number,issueDate,customer,net,vat,gross,status',
      'INV/1/11/2026,2026-11-30,"Kowalski, ""Syn""",10.00,2.30,12.30,unpaid',
      'INV/2/11/2026,2026-11-30,"\'=HYPERLINK(""http://x"")",10.00,2.30,12.30,unpaid',
      '',
    ].join('\r\n'));
  });
});

test('webhook: raw-body signature, refusal of bad signatures, one application per event', async () => {
  await withApp(async ({ acme, hook }) => {
    const c = (await acme('POST', '/customers', { name: 'Kowalski' })).json;
    const inv = (await acme('POST', '/invoices', { customerId: c.id, lines: [line('x', '2', '100.00')] })).json;
    const raw = `{\n  "id": "evt_1",\n  "type": "payment.succeeded",\n  "invoiceId": "${inv.id}",\n  "amount": "100.00"\n}\n`;
    for (const signature of [undefined, '', 'zz', sign(raw).slice(1), sign(raw, 'other')]) assert.strictEqual((await hook(raw, signature)).status, 401);
    await Promise.all([0, 1, 2].map((i) => hook(raw, sign(raw), { instance: i })));
    assert.strictEqual((await hook(raw, sign(raw))).status, 200);
    let now = (await acme('GET', `/invoices/${inv.id}`)).json;
    assert.deepStrictEqual([now.paid, now.status], ['100.00', 'unpaid']);
    const rest = JSON.stringify({ id: 'evt_2', type: 'payment.succeeded', invoiceId: inv.id, amount: '146.00' });
    assert.strictEqual((await hook(rest, sign(rest))).status, 200);
    now = (await acme('GET', `/invoices/${inv.id}`)).json;
    assert.deepStrictEqual([now.paid, now.status], ['246.00', 'paid']);
  }, { instances: 3 });
});

test('webhook refuses everything when no secret is configured', async () => {
  await withApp(async ({ acme, hook }) => {
    const c = (await acme('POST', '/customers', { name: 'Kowalski' })).json;
    const inv = (await acme('POST', '/invoices', { customerId: c.id, lines: [line('x', '1', '1.00')] })).json;
    const raw = JSON.stringify({ id: 'evt_1', type: 'payment.succeeded', invoiceId: inv.id, amount: '1.23' });
    assert.strictEqual((await hook(raw, sign(raw, ''))).status, 401);
    assert.strictEqual((await acme('GET', `/invoices/${inv.id}`)).json.paid, '0.00');
  }, { webhookSecret: '' });
});
