'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { globMatch, parseQuery, snippet, normalize, search, suggest } = require('../src/search.js');

test('glob matching', () => {
  assert.ok(globMatch('inv*ce', 'invoice'));
  assert.ok(globMatch('*port', 'port'));
  assert.ok(globMatch('*', 'anything'));
  assert.ok(!globMatch('a*c', 'abd'));
  const started = Date.now();
  assert.ok(!globMatch('*a*a*a*a*a*a*a*a*a*a*b', 'a'.repeat(5000)));
  assert.ok(Date.now() - started < 500);
});

test('queries never throw and treat metacharacters as separators', () => {
  for (const q of ['(', '[x', 'x\\', '"open', '-', '- -', 'tag:', '(.*)*']) assert.doesNotThrow(() => parseQuery(q));
  const [word] = parseQuery('a.c');
  assert.strictEqual(word.terms.length, 2);
  assert.deepStrictEqual(parseQuery('"gift card').map((e) => e.kind), ['phrase']);
  assert.deepStrictEqual(parseQuery('-status:closed')[0], { negate: true, kind: 'filter', field: 'status', value: 'closed' });
});

test('snippets are escaped before they are marked', () => {
  const html = snippet('refund <img src=x onerror=alert(1)> & more', parseQuery('refund img'));
  assert.strictEqual(html, '<mark>refund</mark> &lt;<mark>img</mark> src=x onerror=alert(1)&gt; &amp; more');
});

test('canonically equivalent text normalizes alike', () => {
  assert.strictEqual(normalize('Café'), normalize('café'));
});

test('search counts only what it is given, with prototype-named tags', () => {
  const t = (id, tags, body) => ({ id, subject: 'Ledger', body, internalNote: 'secretword', status: 'open', tags, updatedAt: id });
  const tickets = [t('1', ['__proto__', 'constructor'], 'entry'), t('2', ['constructor'], 'entry')];
  const res = search(tickets, false, 'entry', { page: 1, size: 20 });
  assert.strictEqual(res.total, 2);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(res.facets.tags)), JSON.parse('{"__proto__":1,"constructor":2}'));
  assert.strictEqual(search(tickets, false, 'secretword', { page: 1, size: 20 }).total, 0);
  assert.strictEqual(search(tickets, true, 'secretword', { page: 1, size: 20 }).total, 2);
  assert.deepStrictEqual(suggest(tickets, false, 'sec'), []);
});

async function withServer(run) {
  let n = 0;
  let time = Date.UTC(2026, 10, 2, 9, 30);
  const apiKeys = createApiKeys();
  const keys = {
    agent: apiKeys.issue({ userId: 'a1', tenantId: 'acme', role: 'agent' }),
    cust: apiKeys.issue({ userId: 'c1', tenantId: 'acme', role: 'customer' }),
    other: apiKeys.issue({ userId: 'c2', tenantId: 'acme', role: 'customer' }),
  };
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => (time += 1000) }, ids: { next: () => `t${(n += 1)}` } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, key, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${keys[key]}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('tickets and search over HTTP', async () => {
  await withServer(async (call) => {
    const created = await call('POST', '/tickets', 'cust', { subject: 'Invoice missing', body: 'Where is my invoice?', assignee: 'x', internalNote: 'x' });
    assert.strictEqual(created.status, 201);
    assert.strictEqual(created.json.assignee, null);
    assert.ok(!('internalNote' in created.json));
    assert.strictEqual((await call('GET', `/tickets/${created.json.id}`, 'other')).status, 404);
    assert.strictEqual((await call('PATCH', `/tickets/${created.json.id}`, 'cust', { status: 'closed' })).status, 403);
    assert.strictEqual((await call('PATCH', `/tickets/${created.json.id}`, 'agent', { internalNote: 'fraudcheck' })).status, 200);
    const found = await call('GET', '/search?q=inv*ce', 'cust');
    assert.strictEqual(found.json.total, 1);
    assert.strictEqual(found.json.hits[0].snippet, 'Where is my <mark>invoice</mark>?');
    assert.strictEqual((await call('GET', '/search?q=fraudcheck', 'cust')).json.total, 0);
    assert.strictEqual((await call('GET', '/search?q=fraudcheck', 'agent')).json.total, 1);
    assert.strictEqual((await call('GET', '/search?q=invoice', 'other')).json.total, 0);
    assert.strictEqual((await call('GET', '/search?q=x&size=51', 'agent')).status, 400);
    assert.deepStrictEqual((await call('GET', '/search/suggest?prefix=INV', 'agent')).json.suggestions, ['invoice']);
    assert.strictEqual((await call('DELETE', `/tickets/${created.json.id}`, 'agent')).status, 204);
    assert.strictEqual((await call('GET', '/search?q=invoice', 'agent')).json.total, 0);
  });
});
