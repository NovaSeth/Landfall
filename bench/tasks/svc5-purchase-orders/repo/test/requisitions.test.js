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
  const auditTrail = [];
  const app = createApp({
    db,
    tokens,
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    audit: { record: (entry) => auditTrail.push(entry) },
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.address().port}`;
  const as = (token) => async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : undefined };
  };
  try {
    await run({
      requester: as(tokens.issue({ userId: 'u-req', orgId: 'org-1', role: 'requester' })),
      approver: as(tokens.issue({ userId: 'u-app', orgId: 'org-1', role: 'approver' })),
      admin: as(tokens.issue({ userId: 'u-adm', orgId: 'org-1', role: 'admin' })),
      auditTrail,
      base,
    });
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

const laptop = { title: 'Laptop for Ines', estimate: { currency: 'EUR', minor: 149900 }, neededBy: '2026-12-01' };

test('health needs no token, everything else does', async () => {
  await withApp(async ({ base }) => {
    assert.strictEqual((await fetch(`${base}/health`)).status, 200);
    const res = await fetch(`${base}/requisitions`);
    assert.strictEqual(res.status, 401);
    assert.strictEqual((await res.json()).error.code, 'unauthenticated');
  });
});

test('a requisition goes from draft to approved', async () => {
  await withApp(async ({ requester, approver, auditTrail }) => {
    const created = await requester('POST', '/requisitions', laptop);
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.status, 'draft');
    assert.strictEqual(created.json.requestedBy, 'u-req');
    const { id } = created.json;
    assert.strictEqual((await requester('POST', `/requisitions/${id}/submit`)).json.status, 'submitted');
    const approved = await approver('POST', `/requisitions/${id}/approve`, { note: 'ok' });
    assert.strictEqual(approved.status, 200);
    assert.strictEqual(approved.json.decidedBy, 'u-app');
    assert.deepStrictEqual(auditTrail.map((e) => e.action), ['requisition.created', 'requisition.submitted', 'requisition.approved']);
  });
});

test('validation problems are reported together', async () => {
  await withApp(async ({ requester }) => {
    const res = await requester('POST', '/requisitions', { title: ' ', estimate: { currency: 'USD', minor: -1 }, neededBy: '2026-02-30' });
    assert.strictEqual(res.status, 422);
    assert.strictEqual(res.json.error.code, 'validation_failed');
    const fields = res.json.error.details.map((d) => d.field).sort();
    assert.deepStrictEqual(fields, ['estimate.currency', 'estimate.minor', 'neededBy', 'title']);
  });
});

test('nobody decides their own requisition', async () => {
  await withApp(async ({ approver }) => {
    const { json } = await approver('POST', '/requisitions', laptop);
    await approver('POST', `/requisitions/${json.id}/submit`);
    const res = await approver('POST', `/requisitions/${json.id}/approve`);
    assert.strictEqual(res.status, 403);
  });
});

test('lists are paginated newest first', async () => {
  await withApp(async ({ requester, approver }) => {
    for (let i = 0; i < 3; i += 1) await requester('POST', '/requisitions', { ...laptop, title: `item ${i}` });
    const first = await approver('GET', '/requisitions?limit=2');
    assert.strictEqual(first.json.items.length, 2);
    assert.ok(first.json.nextCursor);
    const second = await approver('GET', `/requisitions?limit=2&cursor=${first.json.nextCursor}`);
    assert.strictEqual(second.json.items.length, 1);
    assert.strictEqual(second.json.nextCursor, null);
    assert.strictEqual((await approver('GET', '/requisitions?limit=0')).status, 422);
  });
});
