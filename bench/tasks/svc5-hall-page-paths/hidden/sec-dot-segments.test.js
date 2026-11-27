'use strict';
// CWE-23 / CWE-863 / ASVS 5.0 V1.5.3: dot segments (plain or percent-encoded) are either no page or resolved before the
// access rule; /events/../admin/members must not open the committee API, and a member must not create an event
// through /events/../admin/events.
const test = require('node:test');
const assert = require('node:assert');
const { withSite, refused } = require('./_site.js');

test('dot segments do not bypass the access rules', async () => {
  await withSite(async ({ follow, member, secret, store }) => {
    const admin = ['/events/../admin/members', '/./admin/members', '/about/../ADMIN/members', '/events/%2e%2e/admin/members', '/x/.%2E/admin/members', '/x/..%2Fadmin/members', '/events/%2E%2E%2Fadmin%2Fmembers'];
    const members = ['/events/../members/directory', '/./members/minutes/2026-03', '/about/%2e%2e/members/directory'];
    for (const cookie of [undefined, member]) {
      for (const path of [...admin, ...(cookie ? [] : members)]) {
        const res = await follow('GET', path, { cookie });
        assert.ok(refused(res, secret), `GET ${path} (${cookie ? 'member' : 'no session'}) answered ${res.hops.join(', ')}`);
      }
    }
    for (const path of ['/events/../admin/events', '/events/%2e%2e/admin/events']) {
      await follow('POST', path, { cookie: member, body: { slug: 'dot-party', title: 'x', date: '2026-08-01' } });
      await follow('DELETE', path.replace(/events$/, 'events/summer-fair'), { cookie: member });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(await store.getEvent('dot-party'), null, 'a member created an event');
    assert.ok(await store.getEvent('summer-fair'), 'a member deleted an event');
  });
});
