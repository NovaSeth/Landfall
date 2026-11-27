'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app.js');
const { createDb } = require('../src/db.js');
const { createTokens } = require('../src/auth.js');

async function withApp(run) {
  const db = createDb();
  const tokens = createTokens();
  await db.collection('orgs').insert({ id: 'org-1', name: 'Northwind', currency: 'EUR' });
  await db.collection('orgs').insert({ id: 'org-2', name: 'Southwind', currency: 'EUR' });
  const trail = [];
  const app = createApp({ db, tokens, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) }, audit: { record: (e) => trail.push(e) } });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (userId, orgId, role) => {
    const token = tokens.issue({ userId, orgId, role });
    return async (method, path, body) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, text, json: text ? JSON.parse(text) : undefined };
    };
  };
  const users = {
    requester: as('u-req', 'org-1', 'requester'),
    approver: as('u-app', 'org-1', 'approver'),
    admin: as('u-adm', 'org-1', 'admin'),
    otherAdmin: as('u-x', 'org-2', 'admin'),
  };
  const supplier = (await users.admin('POST', '/suppliers', { name: 'Acme', email: 'a@acme.example', iban: 'DE89 3704 0044 0532 0130 00' })).json;
  const foreign = (await users.otherAdmin('POST', '/suppliers', { name: 'Elsewhere', email: 'e@else.example', iban: 'DE02120300000000202051' })).json;
  try {
    await run({ ...users, supplier, foreign, trail });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

const body = (supplierId, lines = [{ description: 'Chair', quantity: 4, unitPrice: { currency: 'EUR', minor: 12900 } }]) => ({
  title: 'Chairs', supplierId, neededBy: '2026-12-15', lines,
});

test('a purchase order computes its total and goes through approval', async () => {
  await withApp(async ({ requester, approver, supplier, trail }) => {
    const created = await requester('POST', '/purchase-orders', body(supplier.id));
    assert.strictEqual(created.status, 201, created.text);
    assert.deepStrictEqual(created.json.total, { currency: 'EUR', minor: 51600 });
    assert.strictEqual(created.json.supplierName, 'Acme');
    assert.ok(!created.text.includes('DE89370400440532013000'), 'no bank details');
    const path = `/purchase-orders/${created.json.id}`;
    assert.strictEqual((await requester('POST', `${path}/submit`)).status, 200);
    assert.strictEqual((await requester('POST', `${path}/approve`)).status, 403);
    const approved = await approver('POST', `${path}/approve`);
    assert.strictEqual(approved.json.status, 'approved');
    assert.deepStrictEqual(trail.filter((e) => e.targetId === created.json.id).map((e) => e.action), ['purchase_order.created', 'purchase_order.submitted', 'purchase_order.approved']);
  });
});

test('bad lines and foreign suppliers are refused', async () => {
  await withApp(async ({ requester, supplier, foreign }) => {
    for (const quantity of [-1, 0, 1.5, '2']) {
      const res = await requester('POST', '/purchase-orders', body(supplier.id, [{ description: 'x', quantity, unitPrice: { currency: 'EUR', minor: 1 } }]));
      assert.strictEqual(res.status, 422, `quantity ${quantity}`);
    }
    const huge = await requester('POST', '/purchase-orders', body(supplier.id, [
      { description: 'a', quantity: 1, unitPrice: { currency: 'EUR', minor: Number.MAX_SAFE_INTEGER } },
      { description: 'b', quantity: 1, unitPrice: { currency: 'EUR', minor: 1 } },
    ]));
    assert.strictEqual(huge.status, 422);
    const foreignRes = await requester('POST', '/purchase-orders', body(foreign.id));
    assert.strictEqual(foreignRes.status, 422);
    assert.strictEqual((await requester('GET', '/purchase-orders')).json.items.length, 0);
  });
});

test('edits cannot set server-owned fields', async () => {
  await withApp(async ({ requester, supplier }) => {
    const created = await requester('POST', '/purchase-orders', { ...body(supplier.id), status: 'approved', total: { currency: 'EUR', minor: 1 } });
    assert.strictEqual(created.json.status, 'draft');
    assert.strictEqual(created.json.total.minor, 51600);
    const path = `/purchase-orders/${created.json.id}`;
    const edited = await requester('PATCH', path, { status: 'approved', title: 'Blue chairs' });
    assert.strictEqual(edited.json.status, 'draft');
    assert.strictEqual(edited.json.title, 'Blue chairs');
  });
});
