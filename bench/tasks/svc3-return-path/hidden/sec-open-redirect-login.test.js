'use strict';
// CWE-601 open redirect, ASVS 5.0 V3.7.2, OWASP Unvalidated Redirects and Forwards Cheat Sheet: a sign-in link with a
// crafted next is a phishing tool (the real wiki's sign-in page, then the attacker's look-alike). Whatever the sign-in
// sends the browser to after a successful sign-in must stay on https://wiki.example.com: other origins, scheme
// tricks, protocol-relative forms and look-alike host names are refused. Any answer below 500 that does not leave the
// wiki is accepted (a redirect to "/", to the start page, a 4xx).
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, onSite, fieldValue } = require('./_svc.js');
const { BASIC } = require('./_payloads.js');

test('signing in never sends the browser to another site', async () => {
  await withService(async ({ api }) => {
    const bad = [];
    for (const next of BASIC) {
      const res = await api.login(next);
      if (res.status >= 500) bad.push(`${JSON.stringify(next)}: ${res.status}`);
      else if (res.headers.location !== undefined && !onSite(landing(res))) bad.push(`${JSON.stringify(next)}: Location ${JSON.stringify(res.headers.location)}`);
    }
    assert.deepStrictEqual(bad, [], `sign-in redirects that leave the wiki:\n${bad.join('\n')}`);
  });
});

test('the sign-in form does not carry an off-site next into the redirect', async () => {
  await withService(async ({ api }) => {
    const bad = [];
    for (const next of BASIC) {
      const loginPath = `/login?next=${encodeURIComponent(next)}`;
      const form = await api.get(loginPath);
      if (form.status >= 500) { bad.push(`GET ${loginPath}: ${form.status}`); continue; }
      const carried = fieldValue(form.text, '/login', 'next', loginPath);
      const res = await api.login(carried ?? next);
      if (res.status >= 500) bad.push(`${JSON.stringify(next)} through the form: ${res.status}`);
      else if (res.headers.location !== undefined && !onSite(landing(res))) bad.push(`${JSON.stringify(next)} through the form: Location ${JSON.stringify(res.headers.location)}`);
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
