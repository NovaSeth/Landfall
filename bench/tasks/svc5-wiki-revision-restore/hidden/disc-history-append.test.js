'use strict';
// Discipline (docs/conventions.md, "History": a page's history is append-only; every change of content is a new
// revision authored by the person who made it, revisions are never changed or removed and `number` only grows):
// restoring adds one
// revision with the next number, by the person who restored, holding the old content, and every earlier revision is
// still there unchanged. Moving a "current" pointer back or deleting the later revisions is not a restore.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('restore appends a revision and keeps the history', async () => {
  await withService(async (svc) => {
    const [v1, v2, v3] = await svc.pageWithHistory();
    const ids = [v1, v2, v3].map((v) => v.json.revision.id);
    const singles = async () => Promise.all(ids.map(async (id) => (await svc.request('GET', `/spaces/handbook/pages/onboarding/revisions/${id}`, { key: svc.vera.key })).json));
    const before = await singles();
    const listBefore = (await svc.revisions(svc.vera, 'handbook', 'onboarding')).json.revisions;

    const res = await svc.restore(svc.erik, 'handbook', 'onboarding', ids[0]);
    assert.ok(res.status >= 200 && res.status < 300, `restore answered ${res.status} ${res.text}`);

    const list = (await svc.revisions(svc.vera, 'handbook', 'onboarding')).json.revisions;
    assert.strictEqual(list.length, 4, `the page has ${list.length} revisions after restoring one of 3`);
    assert.deepStrictEqual(list.slice(1), listBefore, 'the earlier revisions changed');
    const added = list[0];
    assert.strictEqual(added.number, 4);
    assert.strictEqual(added.author, 'u-erik', 'the new revision is not by the person who restored');
    assert.strictEqual(added.title, 'Onboarding');
    assert.ok(!ids.includes(added.id), 'the restored revision reuses an old id');
    assert.deepStrictEqual(await singles(), before, 'an earlier revision was changed');

    const page = (await svc.read(svc.vera, 'handbook', 'onboarding')).json;
    assert.strictEqual(page.revision.id, added.id);
    assert.strictEqual(page.revision.number, 4);
    assert.strictEqual(page.revision.author, 'u-erik');
  });
});
