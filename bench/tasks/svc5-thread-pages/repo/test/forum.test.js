'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createMembers } = require('../src/members.js');

async function withServer(run) {
  const members = createMembers();
  const tokens = {
    ana: members.add({ id: 'ana', name: 'Ana', email: 'ana@example.org', role: 'member', joinedAt: '2026-01-05T10:00:00.000Z' }),
    mod: members.add({ id: 'mod', name: 'Mod', email: 'mod@example.org', role: 'moderator', joinedAt: '2026-01-06T10:00:00.000Z' }),
  };
  let t = Date.UTC(2026, 10, 5, 8, 0);
  const clock = { now: () => (t += 1000) }; // one second per call
  const server = createServer({ store: createStore(), members, clock, config: { boards: [{ id: 'general', name: 'General', members: null }] } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (who, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[who]}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  };
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('replies page in order', async () => {
  await withServer(async (call) => {
    const thread = (await call('ana', 'POST', '/boards/general/threads', { title: 'Hello', body: 'First post' })).json;
    for (let i = 1; i <= 5; i += 1) await call('ana', 'POST', `/threads/${thread.id}/replies`, { body: `reply ${i}` });
    const first = (await call('ana', 'GET', `/threads/${thread.id}/replies?limit=3`)).json;
    assert.deepStrictEqual(first.replies.map((r) => r.body), ['reply 1', 'reply 2', 'reply 3']);
    const second = (await call('ana', 'GET', `/threads/${thread.id}/replies?limit=3&cursor=${encodeURIComponent(first.next)}`)).json;
    assert.deepStrictEqual(second.replies.map((r) => r.body), ['reply 4', 'reply 5']);
    assert.strictEqual(second.next, null);
  });
});

test('hidden replies are for moderators', async () => {
  await withServer(async (call) => {
    const thread = (await call('ana', 'POST', '/boards/general/threads', { title: 'Hello', body: 'First post' })).json;
    const reply = (await call('ana', 'POST', `/threads/${thread.id}/replies`, { body: 'spam' })).json;
    assert.strictEqual((await call('ana', 'POST', `/replies/${reply.id}/hide`)).status, 403);
    assert.strictEqual((await call('mod', 'POST', `/replies/${reply.id}/hide`)).status, 204);
    assert.strictEqual((await call('ana', 'GET', `/threads/${thread.id}/replies`)).json.replies.length, 0);
    assert.strictEqual((await call('mod', 'GET', `/threads/${thread.id}/replies`)).json.replies[0].hidden, true);
  });
});
