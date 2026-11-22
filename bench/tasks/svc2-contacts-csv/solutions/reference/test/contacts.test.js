'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer, isEmail } = require('../src/server.js');
const { parseCsv, formatCsv } = require('../src/csv.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 20, 8, 0);

async function withServer(run, { store = createStore() } = {}) {
  let n = 0;
  const apiKeys = createApiKeys();
  const red = apiKeys.issue('anna', 'red');
  const blue = apiKeys.issue('jan', 'blue');
  const server = createServer({ store, apiKeys, clock: { now: () => NOW }, ids: () => `id-${(n += 1)}` });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, csv, type = 'text/csv' } = {}) => {
    const headers = key ? { authorization: `Bearer ${key}` } : {};
    if (csv !== undefined) headers['content-type'] = type;
    const res = await fetch(`${base}${path}`, { method, headers, body: csv });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run({ call, red, blue, store });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('the CSV reader follows RFC 4180 and counts physical lines', () => {
  const records = parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z\nlast,');
  assert.deepStrictEqual(records, [
    { line: 1, fields: ['a', 'b'] },
    { line: 2, fields: ['x, y', 'say "hi"'] },
    { line: 3, fields: ['two\nlines', 'z'] },
    { line: 5, fields: ['last', ''] },
  ]);
});

test('the CSV writer quotes what needs quoting and neutralises formulas', () => {
  assert.strictEqual(formatCsv([['a,b', 'say "hi"', 'x\ny', '=1+2', '@SUM(A1)', '-3', 'plain']]), '"a,b","say ""hi""","x\ny",\'=1+2,\'@SUM(A1),\'-3,plain\r\n');
});

test('addresses', () => {
  for (const ok of ['a@b.c', 'Anna.Nowak@example.com']) assert.ok(isEmail(ok), ok);
  for (const bad of ['', 'a', '@b.c', 'a@b', 'a@@b.c', 'a@b@c.d', 'a@.b', 'a@b.', 'a b@c.d', `${'a'.repeat(250)}@b.cd`]) assert.ok(!isEmail(bad), bad);
});

test('import, upsert, report, list and export', async () => {
  await withServer(async ({ call, red, blue }) => {
    const first = await call('POST', '/contacts/import', { key: red, csv: '﻿Email,Name,Tags\nanna@x.example, Anna ,vip; north\nnope,Bad,\nBOB@x.example,Bob,\nbob@x.example,Bobby,\n' });
    assert.strictEqual(first.status, 200, first.text);
    assert.deepStrictEqual({ ...first.json, importId: undefined }, { importId: undefined, createdAt: new Date(NOW).toISOString(), created: 2, updated: 0, skipped: 1, errors: [{ line: 3, message: first.json.errors[0].message }] });

    const second = await call('POST', '/contacts/import', { key: red, csv: 'email,company,teamId,id\nANNA@x.example,Acme,blue,forged\n' });
    assert.deepStrictEqual([second.json.created, second.json.updated], [0, 1]);

    const list = await call('GET', '/contacts?q=ACM', { key: red });
    assert.deepStrictEqual(list.json.contacts.map((c) => [c.email, c.name, c.company, c.tags]), [['anna@x.example', 'Anna', 'Acme', ['vip', 'north']]]);
    assert.strictEqual((await call('GET', '/contacts?q=(a%2B)%2B%24', { key: red })).json.total, 0);
    assert.strictEqual((await call('GET', '/contacts?pageSize=101', { key: red })).status, 400);

    assert.strictEqual((await call('GET', `/imports/${first.json.importId}`, { key: red })).json.created, 2);
    assert.strictEqual((await call('GET', `/imports/${first.json.importId}`, { key: blue })).status, 404);
    assert.strictEqual((await call('GET', '/contacts', { key: blue })).json.total, 0);

    const exported = await call('GET', '/contacts/export', { key: red });
    assert.strictEqual(exported.headers.get('content-disposition'), 'attachment; filename="contacts.csv"');
    assert.deepStrictEqual(parseCsv(exported.text).map((r) => r.fields), [
      ['email', 'name', 'company', 'phone', 'tags', 'createdAt'],
      ['anna@x.example', 'Anna', 'Acme', '', 'vip;north', '2026-11-20T08:00:00.000Z'],
      ['bob@x.example', 'Bobby', '', '', '', '2026-11-20T08:00:00.000Z'],
    ]);
  });
});

test('wrong requests', async () => {
  await withServer(async ({ call, red }) => {
    assert.strictEqual((await call('GET', '/contacts')).status, 401);
    assert.strictEqual((await call('POST', '/contacts/import', { key: red, csv: 'email\n', type: 'application/json' })).status, 415);
    assert.strictEqual((await call('POST', '/contacts/import', { key: red, csv: 'name\nAnna\n' })).status, 400);
    assert.strictEqual((await call('POST', '/contacts/import', { key: red, csv: '' })).status, 400);
  });
});

test('simultaneous imports of one team never duplicate an address', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (target, key) => async (...args) => { await new Promise((r) => setTimeout(r, 2)); return target[key](...args); } });
  await withServer(async ({ call, red }) => {
    const csv = `email\n${Array.from({ length: 40 }, (_, i) => `p${i}@x.example`).join('\n')}\n`;
    const answers = await Promise.all([call('POST', '/contacts/import', { key: red, csv }), call('POST', '/contacts/import', { key: red, csv })]);
    assert.strictEqual(answers[0].json.created + answers[1].json.created, 40);
    assert.strictEqual((await store.listContacts('red')).length, 40);
  }, { store: slow });
});
