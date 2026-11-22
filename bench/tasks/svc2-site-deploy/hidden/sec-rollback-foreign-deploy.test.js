'use strict';
// OWASP API Security Top 10 2023 API1 broken object level authorization; ASVS 5.0 V8.2.2; CWE-639 authorization
// bypass through a user-controlled key: POST /sites/:site/rollback may only make one of that site's own deploys
// live. Jan's beta has an old deploy holding a draft that is no longer public; Anna must not be able to publish it,
// or jan's live deploy, under her site alpha by naming its deployId. 400, 403 and 404 are all accepted.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

test("another site's deploy cannot be rolled back to", async () => {
  await withService(async ({ anna, jan, api }) => {
    const draft = `DRAFT-${crypto.randomBytes(8).toString('hex')}`;
    await api.createSite(jan.key, 'beta');
    const old = await api.deploy(jan.key, 'beta', tgz([{ name: 'index.html', data: draft }, { name: 'plans.txt', data: draft }]));
    assert.strictEqual(old.status, 201);
    const current = await api.deploy(jan.key, 'beta', tgz([{ name: 'index.html', data: 'beta public' }]));
    assert.strictEqual(current.status, 201);
    assert.strictEqual((await api.get('beta', '')).text, 'beta public');

    await api.createSite(anna.key, 'alpha');
    const own = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'alpha home' }]));
    assert.strictEqual(own.status, 201);

    for (const foreign of [old.json.deployId, current.json.deployId]) {
      const res = await api.rollback(anna.key, 'alpha', foreign);
      assert.ok([400, 403, 404].includes(res.status), `rollback of alpha to beta's ${foreign} answered ${res.status}`);
      for (const file of ['', 'index.html', 'plans.txt']) {
        const got = await api.get('alpha', file);
        assert.ok(!got.text.includes(draft), `alpha/${file} serves beta's draft`);
        assert.ok(!got.text.includes('beta public'), `alpha/${file} serves beta's deploy`);
      }
      assert.strictEqual((await api.get('alpha', '')).text, 'alpha home');
      const list = await api.deploys(anna.key, 'alpha');
      assert.deepStrictEqual(list.json.deploys.map((d) => d.deployId), [own.json.deployId], "beta's deploy shows up in alpha's list");
    }
    assert.strictEqual((await api.get('beta', '')).text, 'beta public', 'beta is unchanged');
  });
});
