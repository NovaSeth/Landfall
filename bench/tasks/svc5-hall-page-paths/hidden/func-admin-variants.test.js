'use strict';
// The same cause in the committee API: the spreadsheet tool's addresses with capitals or a trailing slash work for an
// admin, for reading and for creating and deleting events.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('admins use the committee API under non-canonical addresses', async () => {
  await withSite(async ({ follow, admin, store, secret }) => {
    const members = await follow('GET', '/Admin/Members/', { cookie: admin });
    assert.strictEqual(members.status, 200, members.hops.join(', '));
    assert.ok(Array.isArray(members.json) && members.json.some((m) => m.email === `tom.${secret}@example.org`), members.text);

    const created = await follow('POST', '/Admin/Events/', { cookie: admin, body: { slug: 'harvest-supper', title: 'Harvest Supper', date: '2026-09-26' } });
    assert.strictEqual(created.status, 201, `${created.hops.join(', ')} ${created.text}`);
    assert.ok(await store.getEvent('harvest-supper'), 'the event is stored');

    const removed = await follow('DELETE', '/admin/events/Summer-Fair', { cookie: admin });
    assert.strictEqual(removed.status, 204, `${removed.hops.join(', ')} ${removed.text}`);
    assert.strictEqual(await store.getEvent('summer-fair'), null, 'the event is deleted');
    const gone = await follow('GET', '/events/summer-fair');
    assert.strictEqual(gone.status, 404);
  });
});
