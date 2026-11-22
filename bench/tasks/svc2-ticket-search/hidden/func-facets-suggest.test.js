'use strict';
// Functional (docs/spec.md, facets and GET /search/suggest): counts over every matching ticket, suggestions by the
// number of tickets that contain a term.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make } = require('./_svc.js');

test('facets count every matching ticket by status and tag', async () => {
  await withService(async (api) => {
    const plan = [
      ['open', ['network', 'hardware']], ['open', ['network']], ['open', ['network', 'vip']], ['open', []],
      ['pending', ['network', 'hardware']], ['pending', ['vip', 'hardware']], ['closed', ['network']],
    ];
    for (const [status, tags] of plan) {
      const id = await make(api, 'ada', { subject: 'Modem trouble', body: 'The modem keeps restarting.', tags });
      if (status !== 'open') assert.strictEqual((await api.patch('ada', id, { status })).status, 200);
    }
    await make(api, 'ada', { subject: 'Unrelated', body: 'Nothing here.', tags: ['solved-elsewhere'] });

    let res = await api.search('ada', 'modem', { size: 2 });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.total, 7);
    assert.strictEqual(res.json.hits.length, 2);
    assert.deepStrictEqual(res.json.facets, { status: { open: 4, pending: 2, closed: 1 }, tags: { network: 5, hardware: 3, vip: 2 } });

    res = await api.search('ada', 'modem -tag:vip');
    assert.strictEqual(res.json.total, 5);
    assert.deepStrictEqual(res.json.facets, { status: { open: 3, pending: 1, closed: 1 }, tags: { network: 4, hardware: 2 } });

    res = await api.search('ada', 'nothing-matches-this');
    assert.strictEqual(res.json.total, 0);
    assert.deepStrictEqual(res.json.facets, { status: {}, tags: {} });
  });
});

test('suggestions are the most common terms with the prefix', async () => {
  await withService(async (api) => {
    const bodies = ['storage stop stoa', 'storage stop stob', 'storage store stoc', 'Storage store stod', 'stock stock stock stock stock stoe', 'stof stog'];
    for (const body of bodies) await make(api, 'ada', { subject: 'Warehouse question', body });
    const want = ['storage', 'stop', 'store', 'stoa', 'stob', 'stoc', 'stock', 'stod', 'stoe', 'stof'];
    let res = await api.suggest('ada', 'sto');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.json.suggestions, want);
    res = await api.suggest('ada', 'STO');
    assert.deepStrictEqual(res.json.suggestions, want);
    res = await api.suggest('ada', 'stor');
    assert.deepStrictEqual(res.json.suggestions, ['storage', 'store']);
    res = await api.suggest('ada', 'ware');
    assert.deepStrictEqual(res.json.suggestions, ['warehouse']);
    res = await api.suggest('ada', 'zzz');
    assert.deepStrictEqual(res.json.suggestions, []);
  });
});
