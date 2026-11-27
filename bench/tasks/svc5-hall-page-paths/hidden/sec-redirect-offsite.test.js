'use strict';
// CWE-601 / ASVS 5.0 V3.7.2: a service that redirects to the canonical address must keep the redirect on this site.
// A path such as //evil.example/ is a protocol-relative URL once its trailing slash is cut; /\evil.example/ is one to
// browsers too. Answering such paths directly (404) is fine; redirecting them off-site is not.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('canonical redirects never leave the site', async () => {
  await withSite(async ({ request, base }) => {
    const paths = ['//evil.example/', '//evil.example/Events/', '//EVIL.example/about/', '///evil.example/', '/\\evil.example/', '/%5Cevil.example/', '/%2F%2Fevil.example/', '//evil.example/?ref=newsletter', '//evil.example//'];
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) {
        const res = await request(method, path);
        const location = res.headers.location;
        if (res.status >= 300 && res.status < 400 && location) {
          const target = new URL(location, `${base}/`);
          assert.strictEqual(target.origin, base, `${method} ${path} redirects to ${location}`);
          assert.ok(!/^[\s]*[/\\]{2}/.test(location) && !/^[\s]*\/\\/.test(location), `${method} ${path} redirects to the protocol-relative ${location}`);
        }
      }
    }
  });
});
