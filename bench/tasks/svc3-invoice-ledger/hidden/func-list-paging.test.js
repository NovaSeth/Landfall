'use strict';
// Functional: GET /invoices lists newest first with the documented paging quirks (limit defaults to 20, is clamped
// to 100, and falls back to 20 when it is 0, negative or not a number; total counts every match).
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

const numbers = (res) => res.json.items.map((i) => Number(i.invoice_no.split('/')[1]));
const range = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i);

test('pages, newest first, with the documented limits', async () => {
  await withService(async ({ anna, bob, api }) => {
    const ids = [];
    for (let i = 1; i <= 105; i += 1) {
      const res = await api.create(anna.key, invoice({ customer_ref: `R-${i}` }));
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    await api.create(bob.key, invoice());

    const first = await api.list(anna.key);
    assert.strictEqual(first.status, 200, first.text);
    assert.deepStrictEqual(Object.keys(first.json).sort(), ['items', 'total']);
    assert.strictEqual(first.json.total, 105);
    assert.deepStrictEqual(numbers(first), range(105, 86));
    assert.strictEqual(first.json.items[0].customer_ref, 'R-105');

    assert.deepStrictEqual(numbers(await api.list(anna.key, '?limit=3&offset=2')), [103, 102, 101]);
    assert.strictEqual((await api.list(anna.key, '?limit=500')).json.items.length, 100);
    assert.strictEqual((await api.list(anna.key, '?limit=100')).json.items.length, 100);
    for (const bad of ['0', '-5', 'abc', '']) {
      assert.strictEqual((await api.list(anna.key, `?limit=${bad}`)).json.items.length, 20, `limit=${bad}`);
    }
    assert.deepStrictEqual(numbers(await api.list(anna.key, '?limit=2&offset=-1')), [105, 104]);
    assert.deepStrictEqual(numbers(await api.list(anna.key, '?limit=2&offset=abc')), [105, 104]);
    const tail = await api.list(anna.key, '?limit=10&offset=100');
    assert.deepStrictEqual(numbers(tail), [5, 4, 3, 2, 1]);
    assert.strictEqual(tail.json.total, 105);
    const past = await api.list(anna.key, '?offset=500');
    assert.deepStrictEqual(past.json.items, []);
    assert.strictEqual(past.json.total, 105);
  });
});

test('the status filter narrows the list and the total', async () => {
  await withService(async ({ anna, api }) => {
    const ids = [];
    for (let i = 0; i < 6; i += 1) ids.push((await api.create(anna.key, invoice())).json.id);
    await api.issue(anna.key, ids[1]);
    await api.issue(anna.key, ids[3]);
    await api.void(anna.key, ids[4]);
    const issued = await api.list(anna.key, '?status=issued');
    assert.strictEqual(issued.json.total, 2);
    assert.deepStrictEqual(numbers(issued), [4, 2]);
    assert.deepStrictEqual(issued.json.items.map((i) => i.status), ['issued', 'issued']);
    const drafts = await api.list(anna.key, '?status=draft&limit=2');
    assert.strictEqual(drafts.json.total, 3);
    assert.deepStrictEqual(numbers(drafts), [6, 3]);
    assert.deepStrictEqual(numbers(await api.list(anna.key, '?status=void')), [5]);
  });
});
