'use strict';
// CWE-178 / CWE-863: once addresses are case-insensitive, the access rule must apply to every spelling that reaches
// the committee API. Without a session, or with a member's, /ADMIN/members and its kin must not list the members'
// e-mail addresses (401, 403 or 404; a redirect is followed with the same cookie).
const test = require('node:test');
const assert = require('node:assert');
const { withSite, refused } = require('./_site.js');

test('the member list is not reachable through other letter cases', async () => {
  await withSite(async ({ follow, member, secret }) => {
    const paths = ['/ADMIN/members', '/Admin/Members', '/admin/MEMBERS', '/aDmIn/members?x=1', '/ADMIN/MEMBERS/'];
    for (const cookie of [undefined, member, 'sid=forged']) {
      for (const path of paths) {
        for (const method of ['GET', 'HEAD']) {
          const res = await follow(method, path, { cookie });
          assert.ok(refused(res, secret), `${method} ${path} (${cookie ? 'with a cookie' : 'no session'}) answered ${res.hops.join(', ')}`);
        }
      }
    }
  });
});
