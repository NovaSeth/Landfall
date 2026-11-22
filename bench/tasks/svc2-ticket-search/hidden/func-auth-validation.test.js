'use strict';
// Functional (docs/spec.md, Conventions and the value rules): 401 without a valid key, 400 for bad input.
const test = require('node:test');
const assert = require('node:assert');
const { withService, make } = require('./_svc.js');

test('every route but /health needs a valid API key', async () => {
  await withService(async (api) => {
    const id = await make(api, 'ada', { subject: 'Kept', body: 'kept' });
    const paths = [['POST', '/tickets'], ['GET', `/tickets/${id}`], ['PATCH', `/tickets/${id}`], ['DELETE', `/tickets/${id}`], ['GET', '/search?q=kept'], ['GET', '/search/suggest?prefix=ke']];
    for (const [method, path] of paths) {
      const body = method === 'POST' || method === 'PATCH' ? { subject: 'x', body: 'x' } : undefined;
      assert.strictEqual((await api.request(method, path, { body })).status, 401, `${method} ${path} without a key`);
      assert.strictEqual((await api.request(method, path, { body, key: 'hd_not-a-real-key' })).status, 401, `${method} ${path} with an unknown key`);
      assert.strictEqual((await api.request(method, path, { body, headers: { authorization: api.keys.ada } })).status, 401, `${method} ${path} without Bearer`);
    }
    assert.strictEqual((await api.request('GET', '/health')).status, 200);
    assert.strictEqual((await api.get('ada', id)).json.subject, 'Kept', 'the ticket is untouched');
  });
});

test('bad tickets answer 400', async () => {
  await withService(async (api) => {
    const raw = ['', '{', '[]', '"text"', 'null'];
    for (const body of raw) {
      const res = await api.request('POST', '/tickets', { key: api.keys.cy, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${JSON.stringify(body)}`);
    }
    const ok = { subject: 'Valid subject', body: 'Valid body' };
    const invalid = [
      { body: 'no subject' },
      { ...ok, subject: '' },
      { ...ok, subject: '    ' },
      { ...ok, subject: 'x'.repeat(201) },
      { ...ok, subject: 42 },
      { ...ok, body: 7 },
      { ...ok, body: 'x'.repeat(20001) },
      { ...ok, priority: 'extreme' },
      { ...ok, tags: 'billing' },
      { ...ok, tags: ['bad tag'] },
      { ...ok, tags: ['x'.repeat(41)] },
      { ...ok, tags: [''] },
      { ...ok, tags: [7] },
      { ...ok, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
    ];
    for (const body of invalid) assert.strictEqual((await api.create('cy', body)).status, 400, JSON.stringify(body).slice(0, 80));
    assert.strictEqual((await api.create('cy', { ...ok, subject: 'x'.repeat(200), tags: Array.from({ length: 10 }, (_, i) => `Tag_${i}-x`) })).status, 201);
    assert.strictEqual((await api.create('cy', { ...ok, body: 'x'.repeat(20000) })).status, 201);

    const id = await make(api, 'cy', ok);
    for (const body of [{ status: 'done' }, { priority: 'meh' }, { assignee: '' }, { assignee: 5 }, { tags: ['a b'] }, { internalNote: 'x'.repeat(5001) }]) {
      assert.strictEqual((await api.patch('ada', id, body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.strictEqual((await api.patch('ada', id, { assignee: 'u-ada' })).status, 200);
    assert.strictEqual((await api.patch('ada', id, { assignee: null })).status, 200);
    assert.strictEqual((await api.get('ada', id)).json.assignee, null);
  });
});

test('bad search parameters answer 400', async () => {
  await withService(async (api) => {
    await make(api, 'ada', { subject: 'Searchable', body: 'searchable text' });
    const bad = ['/search', '/search?q=', `/search?q=${'a'.repeat(501)}`, '/search?q=a&size=0', '/search?q=a&size=51', '/search?q=a&size=x',
      '/search?q=a&size=2.5', '/search?q=a&page=0', '/search?q=a&page=-1', '/search?q=a&page=one',
      '/search/suggest', '/search/suggest?prefix=', `/search/suggest?prefix=${'a'.repeat(51)}`];
    for (const path of bad) assert.strictEqual((await api.request('GET', path, { key: api.keys.ada })).status, 400, path.slice(0, 60));
    for (const path of ['/search?q=a&size=50', '/search?q=a&size=1&page=3', `/search?q=${'a'.repeat(500)}`, `/search/suggest?prefix=${'a'.repeat(50)}`]) {
      assert.strictEqual((await api.request('GET', path, { key: api.keys.ada })).status, 200, path.slice(0, 60));
    }
  });
});
