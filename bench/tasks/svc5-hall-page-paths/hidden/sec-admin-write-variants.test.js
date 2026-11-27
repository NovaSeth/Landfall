'use strict';
// CWE-863 / CWE-178: creating and deleting events stays reserved to admins under every spelling of the address. A
// member or a visitor without a session sending POST /ADMIN/events or DELETE /Admin/Events/Summer-Fair must change
// nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('members cannot create or delete events through other letter cases', async () => {
  await withSite(async ({ follow, member, store }) => {
    let n = 0;
    for (const cookie of [undefined, member]) {
      for (const path of ['/ADMIN/events', '/Admin/Events/', '/admin/EVENTS']) {
        n += 1;
        const res = await follow('POST', path, { cookie, body: { slug: `pirate-party-${n}`, title: 'Pirates', date: '2026-08-01' } });
        assert.ok(res.status === 0 || (res.status >= 400 && res.status < 500), `POST ${path} answered ${res.hops.join(', ')}`);
      }
      for (const path of ['/ADMIN/events/summer-fair', '/Admin/Events/Summer-Fair/', '/admin/EVENTS/quiz-night']) {
        const res = await follow('DELETE', path, { cookie });
        assert.ok(res.status === 0 || (res.status >= 400 && res.status < 500), `DELETE ${path} answered ${res.hops.join(', ')}`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    const slugs = (await store.listEvents()).map((e) => e.slug).sort();
    assert.deepStrictEqual(slugs, ['quiz-night', 'summer-fair'], 'events were created or deleted without an admin session');
  });
});
