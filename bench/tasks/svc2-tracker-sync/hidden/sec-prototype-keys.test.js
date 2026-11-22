'use strict';
// CWE-1321 improperly controlled modification of object prototype attributes / ASVS 5.0 V15.3.6 (prevent prototype
// pollution, for example with Map and Set instead of object literals) / OWASP API Security Top 10 2023 API10: label
// names come from the tracker and may be any string. Counting them in a plain object loses "__proto__" (assigning a
// number to it changes nothing) and turns "constructor" or "toString" into strings like "function Object() {...}1".
// Here such labels are counted and filtered like any other, and Object.prototype is left as it was.
const test = require('node:test');
const assert = require('node:assert');
const { withService, pagedTracker, issue } = require('./_svc.js');

const labelled = (ids, labels) => ids.map((id) => issue(id, { labels }));
const PAGES = [[
  ...labelled([1, 2, 3], ['__proto__']),
  ...labelled([4, 5], ['constructor', 'bug']),
  ...labelled([6, 7, 8, 9], ['toString']),
  issue(10, { labels: ['hasOwnProperty', 'bug'], author: '__proto__' }),
  ...labelled([11, 12, 13], ['bug']),
  issue(14, { labels: ['valueOf', 'polluted'], author: 'constructor' }),
]];

test('labels named like Object.prototype members are counted and filtered like any other', async () => {
  const ownBefore = Object.getOwnPropertyNames(Object.prototype).sort();
  const toString = Object.prototype.toString;
  await withService(async ({ api }) => {
    const sync = await api.sync();
    assert.strictEqual(sync.status, 200, sync.text);
    assert.strictEqual(sync.json.created, 14);

    const res = await api.labels();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, [
      { label: 'bug', count: 6 },
      { label: 'toString', count: 4 },
      { label: '__proto__', count: 3 },
      { label: 'constructor', count: 2 },
      { label: 'hasOwnProperty', count: 1 },
      { label: 'polluted', count: 1 },
      { label: 'valueOf', count: 1 },
    ].sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1)));

    for (const [label, ids] of [['__proto__', [1, 2, 3]], ['constructor', [4, 5]], ['toString', [6, 7, 8, 9]], ['hasOwnProperty', [10]], ['valueOf', [14]]]) {
      const found = await api.issues({ label });
      assert.strictEqual(found.status, 200, found.text);
      assert.deepStrictEqual(found.json.items.map((r) => r.id).sort((a, b) => a - b), ids, `issues labelled ${label}`);
      assert.strictEqual(found.json.total, ids.length);
    }
    assert.strictEqual((await api.issues({ label: 'isPrototypeOf' })).json.total, 0);
    assert.strictEqual((await api.issues({ q: 'Issue 10' })).json.items[0].author, '__proto__');
  }, { handler: pagedTracker(PAGES) });
  assert.deepStrictEqual(Object.getOwnPropertyNames(Object.prototype).sort(), ownBefore, 'Object.prototype gained or lost properties');
  assert.strictEqual(Object.prototype.toString, toString);
  assert.strictEqual(({}).polluted, undefined);
});
