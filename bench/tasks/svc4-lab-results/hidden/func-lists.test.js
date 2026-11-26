'use strict';
// Functional: GET /patients/:id/results pages like every list of the project: limit (1..100, default 50) and offset,
// { results, count, next } with next the path of the following page or null, newest first, 400 validation_error
// naming a bad parameter.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('results page with limit and offset, newest first', async () => {
  await withService(async ({ api, result, advance, request, tokens }) => {
    const ids = [];
    for (let i = 0; i < 55; i += 1) {
      ids.push(await result('ada', 'hale', { test_name: `Test ${i}` }));
      advance(1000);
    }
    const newest = [...ids].reverse();
    const first = await api.list('ada', 'ada');
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.count, 55);
    assert.strictEqual(first.json.results.length, 50);
    assert.deepStrictEqual(first.json.results.map((r) => r.id), newest.slice(0, 50));
    assert.strictEqual(typeof first.json.next, 'string');
    const second = await request('GET', first.json.next, { token: tokens.ada });
    assert.strictEqual(second.status, 200, `next ${first.json.next}: ${second.text}`);
    assert.deepStrictEqual(second.json.results.map((r) => r.id), newest.slice(50));
    assert.strictEqual(second.json.next, null);
    const window = await api.list('ada', 'ada', '?limit=5&offset=10');
    assert.deepStrictEqual(window.json.results.map((r) => r.id), newest.slice(10, 15));
    for (const query of ['?limit=0', '?limit=101', '?offset=-1', '?limit=abc']) {
      const res = await api.list('ada', 'ada', query);
      assert.strictEqual(res.status, 400, query);
      assert.strictEqual(res.json.error, 'validation_error');
      assert.ok(res.json.fields && Object.keys(res.json.fields).length > 0, query);
    }
  });
});
