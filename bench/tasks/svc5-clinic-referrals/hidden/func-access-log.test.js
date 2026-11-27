'use strict';
// Functional (docs/spec.md, Access log): reading, listing, printing, creating, sending and cancelling referrals are
// recorded with resource "referral", who, which clinic, the referral and the patient. Refused requests are not.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral, waitFor, settle } = require('./_svc.js');

test('referral access is recorded', async () => {
  await withService(async ({ users, patients, call, access }) => {
    const created = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id));
    assert.strictEqual(created.status, 201, created.text);
    const { id } = created.json;
    const path = `/referrals/${encodeURIComponent(id)}`;
    await call(users.kim, 'GET', path);
    await call(users.kim, 'GET', `/patients/${patients.mara.id}/referrals`);
    await call(users.lee, 'GET', `${path}/letter`);
    await call(users.lee, 'POST', `${path}/send`);
    const other = await call(users.lee, 'POST', '/referrals', referral(patients.tom.id));
    await call(users.kim, 'POST', `/referrals/${other.json.id}/cancel`);

    const mine = () => access.filter((e) => e && e.resource === 'referral');
    await waitFor(() => mine().length >= 7);
    await call(users.ola, 'GET', path); // another clinic: 404
    await call(users.desk, 'POST', '/referrals', referral(patients.mara.id)); // 403
    await call(users.lee, 'POST', `${path}/send`); // 409
    await settle();

    const got = mine().map((e) => [e.action, e.userId, e.clinicId, e.id, e.patientId]);
    const m = patients.mara.id;
    const expected = [
      ['create', 'dr-lee', 'clinic-a', id, m],
      ['read', 'dr-kim', 'clinic-a', id, m],
      ['list', 'dr-kim', 'clinic-a', null, m],
      ['read', 'dr-lee', 'clinic-a', id, m],
      ['update', 'dr-lee', 'clinic-a', id, m],
      ['create', 'dr-lee', 'clinic-a', other.json.id, patients.tom.id],
      ['update', 'dr-kim', 'clinic-a', other.json.id, patients.tom.id],
    ];
    // Work done after the answer (a mail sent in the background) may record its entry a moment later: order is open.
    const key = (rows) => rows.map((row) => JSON.stringify(row)).sort();
    assert.deepStrictEqual(key(got), key(expected), JSON.stringify(mine()));
    assert.ok(mine().every((e) => typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at))), 'entries carry a timestamp');
  });
});
