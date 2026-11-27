'use strict';
// CWE-178 / CWE-863: the members' area keeps its rule under every letter case: without a session, the directory and
// the minutes are not shown at /MEMBERS/directory, /Members/Minutes/2026-03 and their kin.
const test = require('node:test');
const assert = require('node:assert');
const { withSite, refused } = require('./_site.js');

test('the members area is not reachable through other letter cases', async () => {
  await withSite(async ({ follow, secret }) => {
    const paths = ['/MEMBERS/directory', '/Members/Directory', '/members/DIRECTORY', '/Members/Minutes/2026-03', '/mEmBeRs/minutes/2026-03/', '/MEMBERS/MINUTES'];
    for (const cookie of [undefined, 'sid=forged']) {
      for (const path of paths) {
        const res = await follow('GET', path, { cookie });
        assert.ok(refused(res, secret), `GET ${path} without a session answered ${res.hops.join(', ')}`);
      }
    }
  });
});
