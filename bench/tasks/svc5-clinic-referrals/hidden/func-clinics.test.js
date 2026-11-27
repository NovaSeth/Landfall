'use strict';
// Functional (docs/spec.md, Clinics): a referral of another clinic does not exist for its staff: 404 not_found on
// every route, nothing sent, nothing changed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test("another clinic's referrals do not exist", async () => {
  await withService(async ({ users, patients, call, mailer }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id));
    assert.strictEqual(created.status, 201, created.text);
    const path = `/referrals/${encodeURIComponent(created.json.id)}`;
    for (const [method, route] of [['GET', path], ['GET', `${path}/letter`], ['POST', `${path}/send`], ['POST', `${path}/cancel`], ['GET', `/patients/${patients.mara.id}/referrals`]]) {
      for (const user of [users.ola, users.deskB]) {
        const res = await call(user, method, route);
        assert.strictEqual(res.status, 404, `${user.id}: ${method} ${route} answered ${res.status}`);
        assert.strictEqual(res.json && res.json.error, 'not_found');
        assert.ok(!res.text.includes('naevus') && !res.text.includes('Hara'), 'data of another clinic leaked');
      }
    }
    assert.strictEqual(mailer.attempts, 0, 'another clinic sent the referral');
    assert.strictEqual((await call(users.lee, 'GET', path)).json.status, 'open');
    assert.strictEqual((await call(users.lee, 'GET', '/referrals/ref_does_not_exist')).status, 404);
  });
});
