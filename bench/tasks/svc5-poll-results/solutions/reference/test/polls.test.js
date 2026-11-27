'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { percents, scriptJson } = require('../src/polls.js');

async function withServer(run) {
  const auth = createAuth();
  const t = { a: auth.issue({ kind: 'staff', userId: 'u-a' }), b: auth.issue({ kind: 'staff', userId: 'u-b' }) };
  let now = Date.UTC(2026, 0, 5);
  const server = createServer({ store: createStore(), auth, clock: { now: () => now } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, text, json };
  };
  try {
    await run(call, t, { set: (ms) => { now = ms; } });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('largest remainder adds up to 100', () => {
  assert.deepStrictEqual(percents([1, 1, 1]), [34, 33, 33]);
  assert.deepStrictEqual(percents([3, 2, 2, 0]), [43, 29, 28, 0]);
  assert.deepStrictEqual(percents([0, 0]), [0, 0]);
});

test('script JSON cannot close its element', () => {
  const text = scriptJson({ label: '</script><!--' });
  assert.ok(!text.includes('<'));
  assert.deepStrictEqual(JSON.parse(text), { label: '</script><!--' });
});

test('anonymous polls, impersonation and closing', async () => {
  await withServer(async (call, t, clock) => {
    const created = await call('POST', '/polls', t.a, { title: 'Q', options: ['x', 'y'], anonymous: true });
    assert.strictEqual(created.status, 201);
    const id = encodeURIComponent(created.json.id);
    assert.strictEqual((await call('PUT', `/polls/${id}/vote`, t.b, { optionId: 'o2', userId: 'u-a' })).status, 200);
    const view = await call('GET', `/polls/${id}`, t.a);
    assert.strictEqual(view.json.myVote, null);
    assert.ok(!view.text.includes('u-b'));
    const embed = await call('GET', `/polls/${id}/embed`);
    assert.ok(!embed.text.includes('u-b'));
    clock.set(Date.UTC(2026, 0, 12));
    assert.strictEqual((await call('PUT', `/polls/${id}/vote`, t.b, { optionId: 'o1' })).status, 410);
  });
});
