'use strict';
// What worked must keep working (docs/spec.md): plain return addresses, the fallback to "/", the session cookie,
// pages, search, editing, the language allowlist, the form size limit and the health route.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, where, cookiesOf } = require('./_svc.js');

test('sign-in, sign-out and language keep their plain behaviour', async () => {
  await withService(async ({ api, session }) => {
    const plain = await api.login('/pages/Onboarding');
    assert.strictEqual(plain.status, 303);
    assert.strictEqual(where(landing(plain)), '/pages/Onboarding');
    const sid = cookiesOf(plain).find((c) => c.startsWith('sid='));
    assert.match(sid, /HttpOnly/i);
    assert.match(sid, /SameSite=Lax/i);
    for (const next of [undefined, '', 'https://elsewhere.example/', '//elsewhere.example/x']) {
      const res = await api.login(next);
      assert.strictEqual(res.status, 303);
      assert.strictEqual(landing(res).origin, 'https://wiki.example.com');
      assert.strictEqual(where(landing(res)), '/', `next ${JSON.stringify(next)} went to ${where(landing(res))}`);
    }
    const out = await api.logout(undefined, await session());
    assert.strictEqual(out.status, 303);
    assert.strictEqual(where(landing(out)), '/');
    const bad = await api.language('xx', '/pages/Onboarding');
    assert.strictEqual(bad.status, 303);
    assert.ok(!cookiesOf(bad).some((c) => c.startsWith('lang=')), 'an unknown language set the cookie');
    const unknownUser = await api.login('/', { username: 'mallory', password: 'whatever' });
    assert.strictEqual(unknownUser.status, 401);
  });
});

test('pages, search, editing and limits', async () => {
  await withService(async ({ api, session }) => {
    const page = await api.get('/pages/VPN%20setup');
    assert.strictEqual(page.status, 200);
    assert.match(page.headers['content-type'], /^text\/html; charset=utf-8/i);
    assert.match(page.text, /Install the client/);
    assert.strictEqual((await api.get('/pages/No%20such')).status, 404);
    const found = await api.get('/search?q=badge&tag=office');
    assert.match(found.text, /Z%C3%BCrich%20office/);
    assert.doesNotMatch(found.text, /VPN%20setup/);
    const cookie = await session();
    const saved = await api.post('/pages/New%20page', { text: 'Fresh text #new' }, { cookie });
    assert.strictEqual(saved.status, 303);
    assert.strictEqual(where(landing(saved, '/pages/New%20page')), '/pages/New%20page');
    assert.match((await api.get('/pages/New%20page')).text, /Fresh text/);
    assert.strictEqual((await api.post('/pages/New%20page', { text: 'x'.repeat(10001) }, { cookie })).status, 400);
    const anonymous = await api.post('/pages/New%20page', { text: 'nope' });
    assert.strictEqual(anonymous.status, 303);
    assert.strictEqual(landing(anonymous, '/pages/New%20page').pathname, '/login');
    assert.strictEqual((await api.post('/language', 'next=%2F&lang=de&pad=' + 'x'.repeat(17 * 1024))).status, 413);
    const health = await api.get('/health');
    assert.deepStrictEqual(JSON.parse(health.text), { ok: true });
  });
});
