'use strict';
// Functional: history is newest first (same time: higher id first), entries have the documented shape and times
// from the clock, and the limit rule is the documented one. Only that member and staff may read it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('history order, entry shape and the limit rule', async () => {
  await withService(async ({ tokens, api, clock }) => {
    // 30 adjustments at one frozen time, then 30 purchases one minute apart.
    for (let i = 1; i <= 30; i += 1) {
      assert.strictEqual((await api.adjust(tokens.staff, 'M000103', { points: i, reason: `bulk ${i}` })).status, 201);
    }
    for (let i = 1; i <= 30; i += 1) {
      clock.advance(60_000);
      assert.strictEqual((await api.purchase(tokens.till, { memberNo: 'M000103', receipt: `H-${i}`, amount: '1.00' })).status, 201);
    }
    const all = await api.history(tokens.ola, 'M000103', '?limit=50');
    assert.strictEqual(all.status, 200, all.text);
    assert.strictEqual(all.json.member_no, 'M000103');
    const entries = all.json.entries;
    assert.strictEqual(entries.length, 50);
    for (const e of entries) assert.deepStrictEqual(Object.keys(e).sort(), ['at', 'id', 'points', 'ref', 'type']);
    assert.deepStrictEqual(entries[0], { id: entries[0].id, type: 'earn', points: 10, at: new Date(NOW + 30 * 60_000).toISOString(), ref: 'H-30' });
    assert.deepStrictEqual(entries.slice(0, 30).map((e) => e.ref), Array.from({ length: 30 }, (_, i) => `H-${30 - i}`));
    // The adjustments share one time stamp: higher id first.
    const adjust = entries.slice(30);
    assert.deepStrictEqual(adjust.map((e) => e.ref), Array.from({ length: 20 }, (_, i) => `bulk ${30 - i}`));
    for (const e of adjust) {
      assert.strictEqual(e.type, 'adjust');
      assert.strictEqual(e.at, new Date(NOW).toISOString());
    }
    for (let i = 1; i < entries.length; i += 1) assert.ok(entries[i - 1].id > entries[i].id, 'ids decrease down the list');

    const count = async (query) => (await api.history(tokens.staff, 'M000103', query)).json.entries.length;
    assert.strictEqual(await count(''), 20, 'default');
    assert.strictEqual(await count('?limit=5'), 5);
    assert.strictEqual(await count('?limit=50'), 50);
    assert.strictEqual(await count('?limit=51'), 50, 'above 50 is treated as 50');
    assert.strictEqual(await count('?limit=500'), 50, 'above 50 is treated as 50');
    for (const odd of ['?limit=', '?limit=0', '?limit=-3', '?limit=2.5', '?limit=abc']) {
      assert.strictEqual(await count(odd), 20, `${odd} means the default`);
    }
  });
});

test('only that member and staff read a history', async () => {
  await withService(async ({ tokens, api }) => {
    for (const [token, no] of [[tokens.anna, 'M000102'], [tokens.anna, 'M000999'], [tokens.till, 'M000101']]) {
      const res = await api.history(token, no);
      assert.strictEqual(res.status, 403, `history of ${no} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
      assert.ok(!('entries' in (res.json ?? {})));
    }
    const unknown = await api.history(tokens.staff, 'M000999');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 'NO_MEMBER');
    const empty = await api.history(tokens.anna, 'M000101');
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(empty.json, { member_no: 'M000101', entries: [] });
  });
});
