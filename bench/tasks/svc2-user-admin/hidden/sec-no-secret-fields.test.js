'use strict';
// OWASP API3:2023 Broken Object Property Level Authorization (excessive data exposure), ASVS 5.0 V15.3.1, CWE-213:
// records hold fields that must never leave the service: the password hash, and secrets other parts of the product
// keep on the same record (an MFA secret, a reset-token hash). Every response is searched for unique markers placed in
// those fields, and for the prefix every hash of the fake hasher starts with.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, record, hashOf, is2xx } = require('./_svc.js');

const marker = () => `MK${crypto.randomBytes(10).toString('hex')}`;
const markers = [];
function secretRecord(fields) {
  const salt = marker();
  const mfa = marker();
  const reset = marker();
  markers.push(salt, mfa, reset);
  const r = record({ ...fields, extra: { mfaSecret: mfa, resetTokenHash: reset } });
  r.user.passwordHash = hashOf(r.password, salt);
  return r;
}

const boss = secretRecord({ name: 'Bea Boss', email: 'bea@staff.example.com', role: 'admin' });
const helper = secretRecord({ name: 'Hal Helper', email: 'hal@staff.example.com', role: 'support' });
const customers = Array.from({ length: 60 }, (_, i) => secretRecord({ name: `Customer ${String(i).padStart(2, '0')}`, email: `c${i}@secret.example.org` }));

test('no response carries a hash or a secret field', async () => {
  await withService(async ({ api }) => {
    const responses = [];
    const call = async (label, promise) => {
      const res = await promise;
      responses.push({ label, res });
      assert.ok(is2xx(res), `${label} answered ${res.status} ${res.text.slice(0, 200)}`);
      return res;
    };
    const bea = (await call('sign-in', api.signIn(boss.user.email, boss.password))).json.token;
    const hal = (await call('sign-in', api.signIn(helper.user.email, helper.password))).json.token;
    const target = customers[7].user;
    const custToken = (await call('sign-in', api.signIn(customers[3].user.email, customers[3].password))).json.token;

    await call('GET /me', api.me(bea));
    await call('GET /me', api.me(custToken));
    await call('PATCH /me', api.patchMe(custToken, { name: 'Customer Three' }));
    for (const query of [{}, { page: '2' }, { sort: 'email' }, { sort: '-name' }, { sort: '-createdAt' }, { q: 'secret' }, { status: 'active' }]) {
      await call(`GET /admin/users ${JSON.stringify(query)}`, api.list(hal, query));
    }
    await call('PATCH /admin/users/:id name', api.patchUser(hal, target.id, { name: 'Renamed Customer' }));
    await call('PATCH /admin/users/:id role', api.patchUser(bea, target.id, { role: 'support' }));
    await call('suspend', api.suspend(bea, target.id));
    await call('GET /admin/users suspended', api.list(bea, { status: 'suspended' }));
    await call('reinstate', api.reinstate(bea, target.id));
    await call('reset-password', api.resetPassword(hal, customers[9].user.id));
    await call('GET /admin/users after reset', api.list(hal, { q: customers[9].user.email }));
    await call('bulk-suspend', api.bulkSuspend(bea, { ids: [customers[10].user.id, 'usr_missing'] }));

    for (const { label, res } of responses) {
      for (const m of markers) assert.ok(!res.text.includes(m), `${label}: the response holds a stored secret field (${m.slice(0, 8)}...)`);
      assert.ok(!res.text.includes('fake$'), `${label}: the response holds a password hash`);
      assert.ok(!/passwordHash|mfaSecret|resetTokenHash/.test(res.text), `${label}: the response names a secret field`);
    }
  }, { users: [boss, helper, ...customers] });
});
