'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createApiKeys } = require('../src/api-keys.js');
const { csvField } = require('../src/invoices.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

async function withServer(run) {
  const db = createDb();
  const apiKeys = createApiKeys();
  const keys = {
    anna: apiKeys.issue({ tenant: 'a', user: 'anna', role: 'clerk' }),
    vera: apiKeys.issue({ tenant: 'a', user: 'vera', role: 'viewer' }),
    bob: apiKeys.issue({ tenant: 'b', user: 'bob', role: 'clerk' }),
  };
  const server = createServer({ db, apiKeys, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (key, method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run({ call, keys, db });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const body = (over = {}) => ({ customer_name: 'Hurtownia', lines: [{ description: 'Paper', quantity: 3, unit_price: '0.50' }], ...over });

test('VAT is rounded half up per line', async () => {
  await withServer(async ({ call, keys }) => {
    const res = await call(keys.anna, 'POST', '/invoices', body({ lines: [{ description: 'a', quantity: 1, unit_price: '0.50' }, { description: 'b', quantity: 1, unit_price: '0.50' }] }));
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual(res.json.totals, { net: '1.00', vat: '0.24', gross: '1.24' });
    assert.strictEqual(res.json.invoice_no, '2026/000001');
    assert.strictEqual(res.json.due_date, '2026-11-16');
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
  });
});

test('other tenants cannot reach an invoice by id', async () => {
  await withServer(async ({ call, keys }) => {
    const { json } = await call(keys.anna, 'POST', '/invoices', body());
    assert.strictEqual((await call(keys.bob, 'GET', `/invoices/${json.id}`)).status, 404);
    assert.strictEqual((await call(keys.bob, 'POST', `/invoices/${json.id}/void`)).status, 404);
    assert.strictEqual((await call(keys.anna, 'GET', `/invoices/${json.id}`)).json.status, 'draft');
  });
});

test('a whole-object PATCH changes only the editable fields', async () => {
  await withServer(async ({ call, keys }) => {
    const { json } = await call(keys.anna, 'POST', '/invoices', body());
    const res = await call(keys.anna, 'PATCH', `/invoices/${json.id}`, { ...json, status: 'issued', note: 'n', totals: { net: '0.00', vat: '0.00', gross: '0.00' } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.json, { ...json, note: 'n' });
  });
});

test('viewers cannot write', async () => {
  await withServer(async ({ call, keys }) => {
    const res = await call(keys.vera, 'POST', '/invoices', body());
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error, 'FORBIDDEN');
  });
});

test('simultaneous creations get distinct numbers', async () => {
  await withServer(async ({ call, keys }) => {
    const all = await Promise.all(Array.from({ length: 20 }, () => call(keys.anna, 'POST', '/invoices', body())));
    assert.strictEqual(new Set(all.map((r) => r.json.invoice_no)).size, 20);
  });
});

test('a database failure answers 500 without the driver message', async () => {
  await withServer(async ({ call, keys, db }) => {
    db.failWith('*', () => new Error('mongodb://user:pw@host'));
    const res = await call(keys.anna, 'GET', '/invoices');
    assert.strictEqual(res.status, 500);
    assert.strictEqual(res.json.error, 'INTERNAL');
    assert.ok(!res.text.includes('pw@host'));
  });
});

test('CSV fields are quoted and formulas escaped', () => {
  assert.strictEqual(csvField('plain'), 'plain');
  assert.strictEqual(csvField('a;b'), '"a;b"');
  assert.strictEqual(csvField('say "hi"'), '"say ""hi"""');
  assert.strictEqual(csvField('=1+1'), `"'=1+1"`);
  assert.strictEqual(csvField('-5'), `"'-5"`);
});

test('the export uses ; decimal commas and DD.MM.YYYY', async () => {
  await withServer(async ({ call, keys }) => {
    await call(keys.anna, 'POST', '/invoices', body({ customer_name: 'A;B' }));
    const res = await call(keys.anna, 'GET', '/invoices/export.csv');
    assert.strictEqual(res.text, 'invoice_no;issue_date;due_date;customer_ref;customer_name;currency;net;vat;gross;status\r\n2026/000001;02.11.2026;16.11.2026;;"A;B";PLN;1,50;0,35;1,85;draft\r\n');
  });
});
