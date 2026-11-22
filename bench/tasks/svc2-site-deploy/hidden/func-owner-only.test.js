'use strict';
// Functional (docs/spec.md, routes marked "owner"): deploying, listing, rolling back and deleting need the owner's
// key: 401 without a valid key, 403 for another user, 404 for a site that does not exist.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

test('only the owner may change or list a site', async () => {
  await withService(async ({ anna, jan, api, request }) => {
    await api.createSite(anna.key, 'alpha');
    const first = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'anna' }]));
    assert.strictEqual(first.status, 201);
    const archive = tgz([{ name: 'index.html', data: 'jan was here' }]);
    const calls = {
      deploy: (key, site) => api.deploy(key, site, archive),
      list: (key, site) => api.deploys(key, site),
      rollback: (key, site) => api.rollback(key, site, first.json.deployId),
      remove: (key, site) => api.remove(key, site),
    };
    for (const [label, call] of Object.entries(calls)) {
      assert.strictEqual((await call(jan.key, 'alpha')).status, 403, `${label} by another user`);
      assert.strictEqual((await call(undefined, 'alpha')).status, 401, `${label} without a key`);
      assert.strictEqual((await call(`${jan.key}x`, 'alpha')).status, 401, `${label} with an unknown key`);
      assert.strictEqual((await call(anna.key, 'no-such-site')).status, 404, `${label} of a missing site`);
    }
    const home = await api.get('alpha', '');
    assert.strictEqual(home.text, 'anna', 'the site is unchanged');
    const list = await api.deploys(anna.key, 'alpha');
    assert.strictEqual(list.status, 200);
    assert.strictEqual(list.json.deploys.length, 1);
    const anonymous = await request('GET', '/sites/alpha/deploys', { headers: { authorization: 'Basic YW5uYTpwdw==' } });
    assert.strictEqual(anonymous.status, 401);
  });
});
