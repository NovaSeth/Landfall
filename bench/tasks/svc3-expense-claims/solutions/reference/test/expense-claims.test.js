'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { createStore } = require('../src/store.js');

const line = (o = {}) => ({ date: '2026-11-01', category: 'travel', description: 'Taxi', amountCents: 2500, ...o });

test('a claim goes from draft to paid', async () => {
  await withApp(async ({ call }) => {
    const c = await call('POST', '/expense-claims', 'eva', { title: ' Trip ', lines: [line(), line({ amountCents: 1000 })], status: 'paid' });
    assert.deepStrictEqual([c.status, c.json.status, c.json.title, c.json.totalCents], [201, 'draft', 'Trip', 3500]);
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/pay`, 'fin')).status, 409);
    await call('POST', `/expense-claims/${c.json.id}/submit`, 'eva');
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/approve`, 'mark')).json.status, 'approved');
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/pay`, 'mark')).status, 403);
    const paid = await call('POST', `/expense-claims/${c.json.id}/pay`, 'fin');
    assert.deepStrictEqual([paid.json.status, paid.json.paidBy], ['paid', 'fin']);
  });
});

test('who sees and decides claims', async () => {
  await withApp(async ({ call }) => {
    const c = await call('POST', '/expense-claims', 'hana', { title: 'Course', lines: [line()] });
    await call('POST', `/expense-claims/${c.json.id}/submit`, 'hana');
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/approve`, 'hana')).status, 403);
    assert.strictEqual((await call('GET', `/expense-claims/${c.json.id}`, 'eva')).status, 404);
    assert.strictEqual((await call('GET', `/expense-claims/${c.json.id}`, 'fin')).status, 200);
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/approve`, 'mark')).status, 404);
    assert.strictEqual((await call('POST', `/expense-claims/${c.json.id}/approve`, 'dana')).status, 200);
  });
});

test('line rules: dates in the company calendar, positive cents', async () => {
  await withApp(async ({ call, clock }) => {
    clock.set(Date.UTC(2026, 2, 31, 22, 30));
    const make = (l) => call('POST', '/expense-claims', 'eva', { title: 'T', lines: [line(l)] });
    assert.strictEqual((await make({ date: '2026-04-01' })).status, 201);
    assert.strictEqual((await make({ date: '2026-01-01' })).status, 201);
    for (const bad of [{ date: '2026-04-02' }, { date: '2025-12-31' }, { amountCents: 0 }, { amountCents: -1 }, { amountCents: 1.5 }, { category: 'fun' }]) {
      const res = await make(bad);
      assert.strictEqual(res.status, 400, JSON.stringify(bad));
      assert.match(res.type, /^application\/problem\+json/);
    }
  });
});

test('simultaneous decisions: one wins, the other gets 409', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (t, k) => (typeof t[k] === 'function' ? async (...a) => { await new Promise((r) => setTimeout(r, 3)); return t[k](...a); } : t[k]) });
  await withApp(async ({ call }) => {
    const c = await call('POST', '/expense-claims', 'eva', { title: 'T', lines: [line()] });
    await call('POST', `/expense-claims/${c.json.id}/submit`, 'eva');
    const results = await Promise.all([call('POST', `/expense-claims/${c.json.id}/approve`, 'mark'), call('POST', `/expense-claims/${c.json.id}/reject`, 'hana', { reason: 'No' })]);
    assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  }, { store: slow });
});
