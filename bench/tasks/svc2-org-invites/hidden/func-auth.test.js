'use strict';
// Functional (docs/spec.md, "Conventions"): no key or an unknown key gets 401; a signed-in non-member gets 404 on the
// organization's routes; a member whose role is too low gets 403.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('authentication and roles are enforced', async () => {
  await withService(async ({ api, user, newOrg, invite, join, request }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    const adam = await join(ana, org, 'adam@example.com', 'admin');
    const mia = await join(ana, org, 'mia@example.com', 'member');
    const max = await join(ana, org, 'max@example.com', 'member');
    const pending = await invite(ana, org, 'new@example.com', 'member');
    const o = encodeURIComponent(org);

    const routes = [
      ['POST', '/orgs', { name: 'X' }], ['GET', '/orgs'], ['GET', `/orgs/${o}`], ['PATCH', `/orgs/${o}`, { name: 'X' }],
      ['DELETE', `/orgs/${o}`], ['GET', `/orgs/${o}/members`], ['PATCH', `/orgs/${o}/members/${encodeURIComponent(max.id)}`, { role: 'admin' }],
      ['DELETE', `/orgs/${o}/members/${encodeURIComponent(max.id)}`], ['POST', `/orgs/${o}/invites`, { email: 'x@example.com', role: 'member' }],
      ['GET', `/orgs/${o}/invites`], ['DELETE', `/orgs/${o}/invites/${encodeURIComponent(pending.id)}`], ['POST', '/invites/accept', { token: pending.token }],
    ];
    for (const [method, path, body] of routes) {
      for (const key of [undefined, 'ws_not-a-real-key', '']) {
        const res = await request(method, path, { key, body });
        assert.strictEqual(res.status, 401, `${method} ${path} with key ${JSON.stringify(key)} answered ${res.status}`);
      }
    }
    const raw = await request('GET', `/orgs/${o}`, { body: undefined, key: undefined });
    assert.strictEqual(raw.status, 401);

    const zoe = user('zoe@example.com');
    const orgRoutes = routes.filter(([, path]) => path.startsWith('/orgs/'));
    for (const [method, path, body] of orgRoutes) {
      const res = await request(method, path, { key: zoe.key, body });
      assert.strictEqual(res.status, 404, `non-member: ${method} ${path} answered ${res.status}`);
    }
    assert.strictEqual((await api.getOrg(ana, 'org-that-does-not-exist')).status, 404);

    const adminOnly = orgRoutes.filter(([method, path]) => !(method === 'GET' && (path === `/orgs/${o}` || path.endsWith('/members'))));
    for (const [method, path, body] of adminOnly) {
      const res = await request(method, path, { key: mia.key, body });
      assert.strictEqual(res.status, 403, `member: ${method} ${path} answered ${res.status}`);
    }
    for (const [method, path, body] of [['PATCH', `/orgs/${o}`, { name: 'X' }], ['DELETE', `/orgs/${o}`]]) {
      const res = await request(method, path, { key: adam.key, body });
      assert.strictEqual(res.status, 403, `admin: ${method} ${path} answered ${res.status}`);
    }
    assert.strictEqual((await api.getOrg(mia, org)).status, 200);
    assert.strictEqual((await api.members(mia, org)).status, 200);
    assert.strictEqual((await api.getOrg(ana, org)).json.name, 'Acme', 'a refused rename changed the name');
    assert.strictEqual((await api.members(ana, org)).json.length, 4, 'a refused request changed the members');
    assert.strictEqual((await api.invites(ana, org)).json.length, 1, 'a refused request changed the invitations');
  });
});
