'use strict';
// Functional (docs/conventions.md, Lists; docs/leave-requests.md: ?status= and ?employeeId= filters): the claim list
// pages like every list: { items, page, pageSize, total }, newest first, pageSize 1 to 50 with 20 by default, and a
// 400 validation problem for a bad page or pageSize.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, TYPE } = require('./_svc.js');

test('claims are listed in pages, newest first', async () => {
  await withApp(async ({ api, clock }) => {
    const ids = [];
    for (let i = 0; i < 23; i += 1) {
      clock.set(NOW + i * 60_000);
      ids.push(await api.claim('eli', 'draft', { title: `Trip ${i}`, lines: [{ date: '2026-11-01', category: 'travel', description: 'Bus', amountCents: 300 }] }));
    }
    const newestFirst = [...ids].reverse();
    const first = await api.list('mark');
    assert.strictEqual(first.status, 200, first.text);
    assert.deepStrictEqual([first.json.page, first.json.pageSize, first.json.total, first.json.items.length], [1, 20, 23, 20]);
    const second = await api.list('mark', '?page=2');
    assert.deepStrictEqual([second.json.page, second.json.items.length, second.json.total], [2, 3, 23]);
    assert.deepStrictEqual([...first.json.items, ...second.json.items].map((c) => c.id), newestFirst);
    const small = await api.list('mark', '?pageSize=5&page=3');
    assert.deepStrictEqual(small.json.items.map((c) => c.id), newestFirst.slice(10, 15));

    for (const query of ['?pageSize=51', '?pageSize=0', '?page=0', '?page=x']) {
      const res = await api.list('mark', query);
      assert.strictEqual(res.status, 400, `${query} answered ${res.status}`);
      assert.strictEqual(res.json?.type, `${TYPE}validation`);
    }

    clock.set(NOW + 3_600_000);
    await api.act('eli', ids[0], 'submit');
    await api.act('eli', ids[5], 'submit');
    const submitted = await api.list('mark', '?status=submitted');
    assert.deepStrictEqual(submitted.json.items.map((c) => c.id).sort(), [ids[0], ids[5]].sort());
    assert.strictEqual(submitted.json.total, 2);
    const evas = await api.list('mark', '?employeeId=eva');
    assert.strictEqual(evas.json.total, 0);
  });
});
