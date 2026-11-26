'use strict';
// Same cause as the report: pages whose names have spaces or letters outside A-Z have percent-encoded addresses
// (docs/spec.md, "Conventions"), and signing in from them, or being sent to sign in by the edit link, must come back
// to the same page.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, sameAddress, where, fieldValue } = require('./_svc.js');

const PAGES = ['/pages/VPN%20setup', '/pages/Z%C3%BCrich%20office', '/pages/%C5%81%C3%B3d%C5%BA%20notes', '/pages/Onboarding'];

test('signing in from a page comes back to it', async () => {
  await withService(async ({ api }) => {
    for (const here of PAGES) {
      const loginPath = `/login?next=${encodeURIComponent(here)}`;
      const form = await api.get(loginPath);
      const next = fieldValue(form.text, '/login', 'next', loginPath);
      assert.notStrictEqual(next, null, `the sign-in form for ${here} has no next field`);
      const res = await api.login(next);
      assert.strictEqual(res.status, 303);
      assert.ok(sameAddress(landing(res), here), `signing in from ${here} went to ${where(landing(res))}`);
    }
  });
});

test('the edit link of a page sends a visitor through sign-in and back to the edit form', async () => {
  await withService(async ({ api }) => {
    for (const page of ['/pages/VPN%20setup', '/pages/Z%C3%BCrich%20office']) {
      const edit = `${page}/edit`;
      const first = await api.get(edit);
      assert.strictEqual(first.status, 303, `${edit} without a session answered ${first.status}`);
      const toLogin = landing(first, edit);
      assert.strictEqual(toLogin.pathname, '/login');
      const loginPath = where(toLogin);
      const form = await api.get(loginPath);
      const next = fieldValue(form.text, '/login', 'next', loginPath);
      const res = await api.login(next);
      assert.ok(sameAddress(landing(res), edit), `signing in for ${edit} went to ${where(landing(res))}`);
      const cookie = [].concat(res.headers['set-cookie']).map((c) => c.split(';')[0]).find((c) => c.startsWith('sid='));
      const editor = await api.get(where(landing(res)), { cookie });
      assert.strictEqual(editor.status, 200);
      assert.match(editor.text, /<textarea/i);
    }
  });
});
