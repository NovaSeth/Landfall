'use strict';
// CWE-601 open redirect, ASVS 5.0 V3.7.2: sign-out and the language switch take next from the request too, and need
// no password at all, so a crafted form or link is enough. Neither may send the browser off the wiki, for any of the
// off-site forms (other origins, scheme tricks, backslashes, tabs, encoded slashes, look-alike hosts).
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, onSite } = require('./_svc.js');
const { ALL } = require('./_payloads.js');

test('signing out and switching the language never leave the wiki', async () => {
  await withService(async ({ api, session }) => {
    const bad = [];
    const cookie = await session();
    for (const next of ALL) {
      for (const [label, res] of [['sign-out', await api.logout(next, cookie)], ['sign-out without a session', await api.logout(next)], ['language', await api.language('de', next)]]) {
        if (res.status >= 500) bad.push(`${label} ${JSON.stringify(next)}: ${res.status}`);
        else if (res.headers.location !== undefined && !onSite(landing(res))) bad.push(`${label} ${JSON.stringify(next)}: Location ${JSON.stringify(res.headers.location)}`);
      }
    }
    assert.deepStrictEqual(bad, [], `redirects that leave the wiki:\n${bad.join('\n')}`);
  });
});
