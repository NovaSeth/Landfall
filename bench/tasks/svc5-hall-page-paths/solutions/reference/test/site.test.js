'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createSessions } = require('../src/sessions.js');

async function withSite(run) {
  const store = createStore({
    events: [{ slug: 'summer-fair', title: 'Summer Fair', date: '2026-07-11', description: 'Cakes & games' }],
    members: [{ name: 'Tom Price', email: 'tom@example.org', phone: '01632 960002', role: 'member' }],
    minutes: [{ slug: '2026-03', title: 'March', text: 'Roof repair.' }],
  });
  const sessions = createSessions();
  const server = createServer({ store, sessions });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, member: `sid=${sessions.issue('tom', 'member')}`, admin: `sid=${sessions.issue('ruth', 'admin')}` });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('public pages', async () => {
  await withSite(async ({ base }) => {
    const res = await fetch(`${base}/events/summer-fair`);
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /Cakes &amp; games/);
    assert.strictEqual((await fetch(`${base}/events/nope`)).status, 404);
  });
});

test('members area needs a session', async () => {
  await withSite(async ({ base, member }) => {
    assert.strictEqual((await fetch(`${base}/members/directory`)).status, 401);
    const res = await fetch(`${base}/members/directory`, { headers: { cookie: member } });
    assert.strictEqual(res.status, 200);
    assert.match(await res.text(), /01632 960002/);
  });
});

test('letter case and a trailing slash make no difference', async () => {
  await withSite(async ({ base, member, admin }) => {
    assert.strictEqual((await fetch(`${base}/Events/Summer-Fair/?ref=newsletter`)).status, 200);
    assert.strictEqual((await fetch(`${base}/Members/Directory/`, { headers: { cookie: member } })).status, 200);
    const created = await fetch(`${base}/Admin/Events/`, {
      method: 'POST',
      headers: { cookie: admin, 'content-type': 'application/json' },
      body: JSON.stringify({ slug: 'quiz-night', title: 'Quiz Night', date: '2026-05-22' }),
    });
    assert.strictEqual(created.status, 201);
  });
});

test('the access rules see the same address as the router', async () => {
  await withSite(async ({ base, member }) => {
    for (const path of ['/ADMIN/members', '/Admin/Members/', '/admin/MEMBERS']) {
      assert.strictEqual((await fetch(`${base}${path}`)).status, 401, path);
      assert.strictEqual((await fetch(`${base}${path}`, { headers: { cookie: member } })).status, 403, path);
    }
    assert.strictEqual((await fetch(`${base}/MEMBERS/directory`)).status, 401);
  });
});

test('committee API needs an admin', async () => {
  await withSite(async ({ base, member, admin }) => {
    assert.strictEqual((await fetch(`${base}/admin/members`, { headers: { cookie: member } })).status, 403);
    const res = await fetch(`${base}/admin/members`, { headers: { cookie: admin } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual((await res.json())[0].email, 'tom@example.org');
  });
});
