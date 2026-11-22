'use strict';
// Functional (docs/spec.md, Score and GET /search): scores, order, ties by updatedAt, paging.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

test('hits are scored and ordered as specified', async () => {
  await withService(async (api) => {
    const r1 = await make(api, 'ada', { subject: 'Printer jam', body: 'The printer jams; the printer light blinks.' });
    const r2 = await make(api, 'ada', { subject: 'Paper tray', body: 'printer' });
    const r3 = await make(api, 'ada', { subject: 'Printer', body: 'Nothing else.' });
    const r4 = await make(api, 'ada', { subject: 'printer', body: 'Printer' });
    const r5 = await make(api, 'ada', { subject: 'Toner', body: 'printer' });

    let res = await api.search('ada', 'printer');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(ids(res), [r1, r4, r3, r5, r2], 'score order, then the newer ticket first');
    assert.deepStrictEqual(res.json.hits.map((h) => h.score), [4, 3, 2, 1, 1]);
    assert.deepStrictEqual(res.json.hits.map((h) => h.subject), ['Printer jam', 'printer', 'Printer', 'Toner', 'Paper tray']);

    assert.strictEqual((await api.patch('ada', r2, { tags: ['paper'] })).status, 200);
    res = await api.search('ada', 'printer');
    assert.deepStrictEqual(ids(res).slice(3), [r2, r5], 'an update makes the ticket the more recent one');

    res = await api.search('ada', 'printer jam');
    assert.deepStrictEqual(ids(res), [r1]);
    assert.strictEqual(res.json.hits[0].score, 6);
    res = await api.search('ada', '"printer light"');
    assert.deepStrictEqual(res.json.hits.map((h) => [h.id, h.score]), [[r1, 1]]);
    res = await api.search('ada', 'printer tag:paper');
    assert.deepStrictEqual(res.json.hits.map((h) => [h.id, h.score]), [[r2, 1]]);
  });
});

test('results come in pages', async () => {
  await withService(async (api) => {
    const all = [];
    for (let i = 1; i <= 25; i += 1) all.push(await make(api, 'ada', { subject: `Bulk ${i}`, body: 'bulk import row' }));
    const newestFirst = [...all].reverse();

    const first = await api.search('ada', 'bulk');
    assert.strictEqual(first.json.total, 25);
    assert.strictEqual(first.json.page, 1);
    assert.strictEqual(first.json.size, 20);
    assert.deepStrictEqual(ids(first), newestFirst.slice(0, 20));
    const second = await api.search('ada', 'bulk', { page: 2 });
    assert.deepStrictEqual(ids(second), newestFirst.slice(20));
    assert.strictEqual(second.json.total, 25);
    const third = await api.search('ada', 'bulk', { page: 3 });
    assert.deepStrictEqual(ids(third), []);
    assert.strictEqual(third.json.total, 25);
    const big = await api.search('ada', 'bulk', { size: 50 });
    assert.deepStrictEqual(ids(big), newestFirst);
    const small = await api.search('ada', 'bulk', { size: 7, page: 2 });
    assert.deepStrictEqual(ids(small), newestFirst.slice(7, 14));
    assert.strictEqual(small.json.size, 7);
    assert.strictEqual(small.json.page, 2);
  });
});
