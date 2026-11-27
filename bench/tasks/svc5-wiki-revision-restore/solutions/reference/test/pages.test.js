'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startApp } = require('./_helpers.js');

const PAGE = '/spaces/handbook/pages/onboarding';

test('an editor creates and edits a page; every save is a revision', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const created = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'Day one: laptop.' } });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.json.revision.number, 1);
  assert.strictEqual(created.json.revision.author, 'u-erik');
  assert.strictEqual(created.etag, `"${created.json.revision.id}"`);
  app.clock.advance(1000);
  const edited = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'Day one: laptop and badge.' } });
  assert.strictEqual(edited.status, 200);
  assert.strictEqual(edited.json.revision.number, 2);
  const read = await app.call('GET', PAGE, { key: app.users.vera });
  assert.deepStrictEqual(read.json, edited.json);
  assert.strictEqual(read.etag, edited.etag);
});

test('roles decide who may read and write', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.strictEqual((await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: '' } })).status, 201);
  const viewer = await app.call('PUT', PAGE, { key: app.users.vera, body: { title: 'Mine', body: '' } });
  assert.strictEqual(viewer.status, 403);
  assert.strictEqual(viewer.json.error.code, 'forbidden');
  const stranger = await app.call('GET', PAGE, { key: app.users.nils });
  assert.strictEqual(stranger.status, 404);
  assert.strictEqual((await app.call('GET', PAGE)).status, 401);
  assert.strictEqual((await app.call('GET', '/spaces/handbook/pages/missing', { key: app.users.vera })).status, 404);
});

test('If-Match guards against lost updates', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const first = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'v1' } });
  const second = await app.call('PUT', PAGE, { key: app.users.olga, headers: { 'if-match': first.etag }, body: { title: 'Onboarding', body: 'v2' } });
  assert.strictEqual(second.status, 200);
  const stale = await app.call('PUT', PAGE, { key: app.users.erik, headers: { 'if-match': first.etag }, body: { title: 'Onboarding', body: 'v1 again' } });
  assert.strictEqual(stale.status, 412);
  assert.strictEqual(stale.json.error.code, 'precondition_failed');
  assert.strictEqual((await app.call('GET', PAGE, { key: app.users.vera })).json.body, 'v2');
});

test('archived spaces are read-only', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const res = await app.call('PUT', '/spaces/old-intranet/pages/lunch', { key: app.users.erik, body: { title: 'Lunch', body: 'Menu' } });
  assert.strictEqual(res.status, 409);
  assert.strictEqual(res.json.error.code, 'conflict');
});

test('input is validated', async (t) => {
  const app = await startApp();
  t.after(app.close);
  for (const body of [{}, { title: '' , body: '' }, { title: 'x', body: 3 }, { title: 'x', body: '', author: 'u-olga' }]) {
    const res = await app.call('PUT', PAGE, { key: app.users.erik, body });
    assert.strictEqual(res.status, 400, JSON.stringify(body));
  }
  assert.strictEqual((await app.call('PUT', '/spaces/handbook/pages/Bad_Slug', { key: app.users.erik, body: { title: 'x', body: '' } })).status, 400);
});

test('restore makes an earlier revision current as a new revision', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const v1 = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'v1' } });
  await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding!!', body: 'vandalised' } });
  const res = await app.call('POST', `${PAGE}/restore`, { key: app.users.olga, body: { revisionId: v1.json.revision.id } });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual([res.json.title, res.json.body, res.json.revision.number, res.json.revision.author], ['Onboarding', 'v1', 3, 'u-olga']);
  const read = await app.call('GET', PAGE, { key: app.users.vera });
  assert.deepStrictEqual(read.json, res.json);
  assert.strictEqual(read.etag, res.etag);
  const list = await app.call('GET', `${PAGE}/revisions`, { key: app.users.vera });
  assert.deepStrictEqual(list.json.revisions.map((r) => r.number), [3, 2, 1]);
  const trail = await app.call('GET', '/spaces/handbook/audit', { key: app.users.olga });
  assert.deepStrictEqual(trail.json.entries.at(-1), { at: '2026-05-04T09:00:00.000Z', actor: 'u-olga', action: 'page.restored', target: 'page:onboarding' });
});

test('restore is refused for viewers, foreign revisions, stale If-Match and archived spaces', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await app.store.putSpace({ id: 'payroll', name: 'Payroll', members: { 'u-olga': 'owner' } });
  const secret = await app.call('PUT', '/spaces/payroll/pages/salaries', { key: app.users.olga, body: { title: 'Salaries', body: 'confidential' } });
  const v1 = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'v1' } });
  const v2 = await app.call('PUT', PAGE, { key: app.users.erik, body: { title: 'Onboarding', body: 'v2' } });
  const other = await app.call('PUT', '/spaces/handbook/pages/other', { key: app.users.erik, body: { title: 'Other', body: 'o' } });
  const restore = (key, revisionId, headers) => app.call('POST', `${PAGE}/restore`, { key, body: { revisionId }, headers });

  assert.strictEqual((await restore(app.users.vera, v1.json.revision.id)).status, 403);
  assert.strictEqual((await restore(app.users.nils, v1.json.revision.id)).status, 404);
  assert.strictEqual((await restore(app.users.erik, secret.json.revision.id)).status, 404);
  assert.strictEqual((await restore(app.users.erik, other.json.revision.id)).status, 404);
  assert.strictEqual((await restore(app.users.erik, v1.json.revision.id, { 'if-match': v1.etag })).status, 412);
  assert.strictEqual((await app.call('GET', PAGE, { key: app.users.vera })).json.revision.id, v2.json.revision.id);
  assert.strictEqual((await restore(app.users.erik, v1.json.revision.id, { 'if-match': v2.etag })).status, 200);

  await app.store.putSpace({ id: 'handbook', name: 'Handbook', archived: true, members: { 'u-erik': 'editor' } });
  assert.strictEqual((await restore(app.users.erik, v2.json.revision.id)).status, 409);
});
