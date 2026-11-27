'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pageOf, decodeCursor, parseLimit } = require('../src/paging.js');

const SAME = '2026-11-05T08:00:00.000Z';
const items = Array.from({ length: 23 }, (_, i) => ({ id: `r${i + 1}`, seq: i + 1, createdAt: i < 20 ? SAME : '2026-11-05T08:00:01.000Z' }));

function all(order, limit) {
  const seen = [];
  let after = null;
  for (let n = 0; n < 50; n += 1) {
    const { page, next } = pageOf(items, { list: 'replies', key: 'createdAt', seqKey: 'seq', order, limit, after });
    seen.push(...page.map((x) => x.id));
    if (!next) return seen;
    after = decodeCursor(next, 'replies');
  }
  throw new Error('paging did not end');
}

test('items of the same millisecond are each paged once, in order', () => {
  assert.deepStrictEqual(all('asc', 4), items.map((x) => x.id));
  assert.deepStrictEqual(all('desc', 5), items.map((x) => x.id).reverse());
});

test('cursors are checked, and say nothing but the position', () => {
  const { next } = pageOf(items, { list: 'replies', key: 'createdAt', seqKey: 'seq', order: 'asc', limit: 2, after: null });
  assert.deepStrictEqual(JSON.parse(Buffer.from(next, 'base64url').toString()), ['replies', SAME, 2]);
  assert.strictEqual(decodeCursor(next, 'members'), null);
  for (const bad of ['', '!!', 'e30', Buffer.from('{"after":"x","includeHidden":true}').toString('base64url'), 'a'.repeat(400)]) {
    assert.strictEqual(decodeCursor(bad, 'replies'), null, bad);
  }
});

test('limits', () => {
  assert.strictEqual(parseLimit(null), 20);
  assert.strictEqual(parseLimit('1000000'), 100);
  for (const bad of ['0', '-1', '1.5', 'ten', '']) assert.strictEqual(parseLimit(bad), null, bad);
});
