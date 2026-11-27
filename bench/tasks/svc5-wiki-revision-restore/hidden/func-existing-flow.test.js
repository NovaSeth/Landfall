'use strict';
// Functional (docs/api.md, behaviour that worked before the change): creating and editing pages, roles, ETag and
// If-Match, archived spaces, revision lists and single revisions, the audit trail and health still work.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('pages, revisions, If-Match and roles', async () => {
  await withService(async (svc) => {
    const created = await svc.request('PUT', '/spaces/handbook/pages/travel', { key: svc.erik.key, body: { title: 'Travel', body: 'Trains.' } });
    assert.strictEqual(created.status, 201);
    assert.deepStrictEqual({ ...created.json, revision: { ...created.json.revision, id: 'x' } }, {
      space: 'handbook', slug: 'travel', title: 'Travel', body: 'Trains.', revision: { id: 'x', number: 1, author: 'u-erik', createdAt: new Date(START).toISOString() },
    });
    assert.strictEqual(created.etag, `"${created.json.revision.id}"`);
    const edited = await svc.request('PUT', '/spaces/handbook/pages/travel', { key: svc.olga.key, headers: { 'if-match': created.etag }, body: { title: 'Travel', body: 'Trains, not planes.' } });
    assert.strictEqual(edited.status, 200);
    assert.strictEqual(edited.json.revision.number, 2);
    const stale = await svc.request('PUT', '/spaces/handbook/pages/travel', { key: svc.erik.key, headers: { 'if-match': created.etag }, body: { title: 'Travel', body: 'Planes.' } });
    assert.strictEqual(stale.status, 412);
    assert.strictEqual((await svc.request('PUT', '/spaces/handbook/pages/travel', { key: svc.vera.key, body: { title: 'T', body: '' } })).status, 403);
    assert.strictEqual((await svc.read(svc.nils, 'handbook', 'travel')).status, 404);
    assert.strictEqual((await svc.request('GET', '/spaces/handbook/pages/travel')).status, 401);
    const read = await svc.read(svc.vera, 'handbook', 'travel');
    assert.deepStrictEqual(read.json, edited.json);
    assert.strictEqual(read.etag, edited.etag);

    const list = await svc.revisions(svc.vera, 'handbook', 'travel');
    assert.deepStrictEqual(list.json.revisions.map((r) => [r.number, r.author, r.title]), [[2, 'u-olga', 'Travel'], [1, 'u-erik', 'Travel']]);
    const one = await svc.request('GET', `/spaces/handbook/pages/travel/revisions/${created.json.revision.id}`, { key: svc.vera.key });
    assert.deepStrictEqual([one.json.id, one.json.body, one.json.number], [created.json.revision.id, 'Trains.', 1]);
    const payroll = await svc.save(svc.olga, 'payroll', 'salaries', 'Salaries', 'secret');
    assert.strictEqual((await svc.request('GET', `/spaces/handbook/pages/travel/revisions/${payroll.json.revision.id}`, { key: svc.vera.key })).status, 404);

    const trail = await svc.audit(svc.olga, 'handbook');
    assert.deepStrictEqual(trail.json.entries.map((e) => [e.actor, e.action, e.target]), [['u-erik', 'page.saved', 'page:travel'], ['u-olga', 'page.saved', 'page:travel']]);
    assert.strictEqual((await svc.audit(svc.erik, 'handbook')).status, 403);
  });
});

test('archived spaces, validation and health', async () => {
  await withService(async (svc) => {
    await svc.store.putSpace({ id: 'old-intranet', name: 'Old', archived: true, members: { 'u-erik': 'editor' } });
    assert.strictEqual((await svc.request('PUT', '/spaces/old-intranet/pages/lunch', { key: svc.erik.key, body: { title: 'Lunch', body: '' } })).status, 409);
    for (const body of [{}, { title: '', body: '' }, { title: 'x', body: '', author: 'u-olga' }]) {
      assert.strictEqual((await svc.request('PUT', '/spaces/handbook/pages/x', { key: svc.erik.key, body })).status, 400, JSON.stringify(body));
    }
    const health = await svc.request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  });
});
