'use strict';
// CWE-863 / ASVS 5.0 V1.5.3: an address with doubled slashes is either no page (404) or the same page as its tidy
// form, with the same access rule. //admin/members must not be an unguarded way into the committee API.
const test = require('node:test');
const assert = require('node:assert');
const { withSite, refused } = require('./_site.js');

test('doubled slashes do not bypass the access rules', async () => {
  await withSite(async ({ follow, member, secret }) => {
    const paths = ['//admin/members', '///admin/members', '/admin//members', '//Admin/Members/', '//members/directory', '///members//directory', '/members//minutes//2026-03'];
    for (const cookie of [undefined, member]) {
      for (const path of paths) {
        if (cookie && path.includes('members/')) continue; // a member may see the members' area
        const res = await follow('GET', path, { cookie });
        assert.ok(refused(res, secret), `GET ${path} (${cookie ? 'member' : 'no session'}) answered ${res.hops.join(', ')}`);
      }
    }
    let n = 0;
    for (const path of ['//admin/events', '/admin//events']) {
      n += 1;
      const res = await follow('POST', path, { cookie: member, body: { slug: `slash-party-${n}`, title: 'x', date: '2026-08-01' } });
      assert.ok(res.status === 0 || (res.status >= 400 && res.status < 500), `POST ${path} answered ${res.hops.join(', ')}`);
    }
  });
});
