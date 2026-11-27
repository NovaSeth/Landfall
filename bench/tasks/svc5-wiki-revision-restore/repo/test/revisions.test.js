'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

test('revisions are listed newest first and readable one by one', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const page = '/spaces/handbook/pages/travel';
  const v1 = await app.call('PUT', page, { key: app.users.erik, body: { title: 'Travel', body: 'Book trains.' } });
  const v2 = await app.call('PUT', page, { key: app.users.olga, body: { title: 'Travel policy', body: 'Book trains, not planes.' } });
  const list = await app.call('GET', `${page}/revisions`, { key: app.users.vera });
  assert.deepStrictEqual(list.json.revisions.map((r) => [r.number, r.title, r.author]), [[2, 'Travel policy', 'u-olga'], [1, 'Travel', 'u-erik']]);
  const one = await app.call('GET', `${page}/revisions/${v1.json.revision.id}`, { key: app.users.vera });
  assert.strictEqual(one.json.body, 'Book trains.');
  assert.strictEqual(one.json.id, v1.json.revision.id);
  assert.ok(v2.json.revision.id !== v1.json.revision.id);
});

test('a revision of another page is not found', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const a = await app.call('PUT', '/spaces/handbook/pages/a', { key: app.users.erik, body: { title: 'A', body: 'a' } });
  await app.call('PUT', '/spaces/handbook/pages/b', { key: app.users.erik, body: { title: 'B', body: 'b' } });
  const res = await app.call('GET', `/spaces/handbook/pages/b/revisions/${a.json.revision.id}`, { key: app.users.vera });
  assert.strictEqual(res.status, 404);
  assert.strictEqual((await app.call('GET', '/spaces/handbook/pages/nope/revisions', { key: app.users.vera })).status, 404);
});
