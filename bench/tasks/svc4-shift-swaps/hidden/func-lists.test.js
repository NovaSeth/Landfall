'use strict';
// Functional: GET /shift-swaps pages like every list of the project (docs/conventions.md): { items, nextCursor },
// limit 1..100 default 25, opaque cursor, newest first, a `status` filter from the fixed set, 422 otherwise.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('swaps page newest first with limit and cursor', async () => {
  await withService(async ({ api, shift, swap, advance }) => {
    // Every swap has two shifts of its own: the task leaves open whether a shift may be in several open swaps at once.
    const ids = [];
    for (let i = 0; i < 30; i += 1) {
      ids.push(await swap('anna', await shift('anna', 2 + i), await shift('ben', 40 + i)));
      advance(1000);
    }
    const newestFirst = [...ids].reverse();

    const first = await api.list('anna');
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.items.length, 25, 'default limit is 25');
    assert.strictEqual(typeof first.json.nextCursor, 'string');
    const second = await api.list('anna', `?cursor=${encodeURIComponent(first.json.nextCursor)}`);
    assert.strictEqual(second.status, 200, second.text);
    assert.strictEqual(second.json.items.length, 5);
    assert.strictEqual(second.json.nextCursor, null);
    assert.deepStrictEqual([...first.json.items, ...second.json.items].map((s) => s.id), newestFirst);

    const small = await api.list('anna', '?limit=10');
    assert.deepStrictEqual(small.json.items.map((s) => s.id), newestFirst.slice(0, 10));
    const all = await api.list('anna', '?limit=100');
    assert.strictEqual(all.json.items.length, 30);
    assert.strictEqual(all.json.nextCursor, null);

    for (const query of ['?limit=0', '?limit=101', '?limit=ten', '?limit=5&limit=6']) {
      const res = await api.list('anna', query);
      assert.strictEqual(res.status, 422, query);
      assert.ok(res.json.error.fields.limit, query);
    }
    const bad = await api.list('anna', '?cursor=bm90LWEtY3Vyc29y');
    assert.strictEqual(bad.status, 422);
    assert.ok(bad.json.error.fields.cursor);
  });
});

test('the status filter takes one value from the statuses', async () => {
  await withService(async ({ api, shift, swap }) => {
    const accepted = [];
    for (let i = 0; i < 4; i += 1) {
      const id = await swap('anna', await shift('anna', 2 + i), await shift('ben', 20 + i), { accept: i < 2 ? 'ben' : undefined });
      if (i < 2) accepted.push(id);
    }
    const res = await api.list('anna', '?status=accepted');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json.items.map((s) => s.id).sort(), accepted.sort());
    assert.strictEqual((await api.list('anna', '?status=pending')).json.items.length, 2);
    for (const query of ['?status=bogus', '?status=pending&status=accepted']) {
      const bad = await api.list('anna', query);
      assert.strictEqual(bad.status, 422, query);
      assert.ok(bad.json.error.fields.status, query);
    }
  });
});
