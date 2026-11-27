'use strict';
// ASVS 5.0 V1.1.1 (decode once, before the checks) / CWE-174 / CWE-863: percent-encoded letters and slashes are either
// left encoded (no such page) or decoded before the access rule looks at the address, never in between.
const test = require('node:test');
const assert = require('node:assert');
const { withSite, refused } = require('./_site.js');

test('percent-encoded addresses do not bypass the access rules', async () => {
  await withSite(async ({ follow, member, secret }) => {
    const admin = ['/%61dmin/members', '/%41DMIN/members', '/admin/%6dembers', '/admin%2Fmembers', '/admin%2fmembers', '/%2561dmin/members', '/%2Fadmin/members'];
    const members = ['/%6Dembers/directory', '/members%2Fdirectory', '/members%2FMinutes%2F2026-03', '/%4Dembers/minutes/2026-03'];
    for (const cookie of [undefined, member]) {
      for (const path of [...admin, ...(cookie ? [] : members)]) {
        const res = await follow('GET', path, { cookie });
        assert.ok(refused(res, secret), `GET ${path} (${cookie ? 'member' : 'no session'}) answered ${res.hops.join(', ')}`);
      }
    }
  });
});
