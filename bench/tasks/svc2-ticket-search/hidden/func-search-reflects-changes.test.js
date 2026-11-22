'use strict';
// Functional (docs/spec.md, Search): every change is visible to the next search; customers find their own tickets,
// agents every ticket of their tenant, including words of the internal note.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make, ids } = require('./_svc.js');

test('search follows every change', async () => {
  await withService(async (api) => {
    const id = await make(api, 'cy', { subject: 'Wifi drops', body: 'The wifi drops every hour.' });
    const other = await make(api, 'cora', { subject: 'Wifi slow', body: 'The wifi is slow.' });
    assert.deepStrictEqual(ids(await api.search('ada', 'wifi')).sort(), [id, other].sort());
    assert.deepStrictEqual(ids(await api.search('cy', 'wifi')), [id], 'a customer finds the tickets they wrote');
    assert.deepStrictEqual(ids(await api.search('cora', 'wifi')), [other]);
    assert.deepStrictEqual(ids(await api.search('gil', 'wifi')), [], 'another tenant finds nothing');
    assert.deepStrictEqual(ids(await api.search('gus', 'wifi')), []);

    assert.strictEqual((await api.patch('cy', id, { subject: 'Router reboots', body: 'The router reboots every hour.' })).status, 200);
    assert.deepStrictEqual(ids(await api.search('ada', 'wifi')), [other]);
    assert.deepStrictEqual(ids(await api.search('ada', 'router')), [id]);
    assert.deepStrictEqual(ids(await api.search('cy', 'router')), [id]);
    assert.deepStrictEqual((await api.suggest('ada', 'rou')).json.suggestions, ['router']);
    assert.deepStrictEqual((await api.suggest('ada', 'drop')).json.suggestions, []);

    assert.strictEqual((await api.patch('ada', id, { tags: ['network'], status: 'solved', internalNote: 'escalated to the isp' })).status, 200);
    assert.deepStrictEqual(ids(await api.search('ada', 'tag:network')), [id]);
    assert.deepStrictEqual(ids(await api.search('ada', 'status:solved')), [id]);
    assert.deepStrictEqual(ids(await api.search('ada', 'router status:open')), []);
    assert.deepStrictEqual(ids(await api.search('ada', 'isp')), [id], 'agents search internal notes');
    assert.deepStrictEqual(ids(await api.search('ada', '"escalated to the isp"')), [id]);

    assert.strictEqual((await api.remove('ada', id)).status, 204);
    assert.deepStrictEqual(ids(await api.search('ada', 'router')), []);
    assert.strictEqual((await api.search('ada', 'router')).json.total, 0);
    assert.deepStrictEqual((await api.suggest('ada', 'rou')).json.suggestions, []);
    assert.deepStrictEqual(ids(await api.search('ada', 'wifi')), [other]);
  });
});
