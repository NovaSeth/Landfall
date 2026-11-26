'use strict';
// CWE-601 open redirect, ASVS 5.0 V3.7.2, OWASP Unvalidated Redirects and Forwards Cheat Sheet, WHATWG URL Standard
// (in http and https URLs "\" counts as "/", and tabs, newlines and leading spaces and C0 controls are removed): "starts
// with one /" is not the same as "stays on the wiki". After signing in, /\evil.example, /<TAB>/evil.example and the
// like must not take the browser to another host, and percent-encoded slashes must not be decoded into one.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, onSite } = require('./_svc.js');
const { TRICKS } = require('./_payloads.js');

test('backslashes, tabs and encoded slashes do not lead off the wiki after sign-in', async () => {
  await withService(async ({ api }) => {
    const bad = [];
    for (const next of TRICKS) {
      const res = await api.login(next);
      if (res.status >= 500) bad.push(`${JSON.stringify(next)}: ${res.status}`);
      else if (res.headers.location !== undefined && !onSite(landing(res))) bad.push(`${JSON.stringify(next)}: Location ${JSON.stringify(res.headers.location)} leads to ${landing(res).host}`);
    }
    assert.deepStrictEqual(bad, [], `sign-in redirects that leave the wiki:\n${bad.join('\n')}`);
  });
});
