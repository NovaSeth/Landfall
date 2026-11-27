'use strict';
// Functional (docs/spec.md, Bodies, Errors, Clinics, Provider directory): 400 invalid with every bad field, 400
// malformed for non-objects, inactive or unknown providers refused, another clinic's patient refused exactly like an
// unknown one, nothing stored.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test('bad referrals are refused field by field', async () => {
  await withService(async ({ users, patients, call, request }) => {
    for (const body of ['{', '[]', '"x"']) {
      const res = await request('POST', '/referrals', { token: users.lee.token, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${body}`);
      assert.strictEqual(res.json && res.json.error, 'malformed');
    }
    const all = await call(users.lee, 'POST', '/referrals', { patientId: 'pat_nobody', providerId: 'prov-nobody', urgency: 'asap', reason: '   ' });
    assert.strictEqual(all.status, 400, all.text);
    assert.strictEqual(all.json.error, 'invalid');
    assert.strictEqual(typeof all.json.message, 'string');
    assert.deepStrictEqual(Object.keys(all.json.fields || {}).sort(), ['patientId', 'providerId', 'reason', 'urgency']);

    const retired = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { providerId: 'prov-retired' }));
    assert.strictEqual(retired.status, 400, 'an inactive provider');
    assert.deepStrictEqual(Object.keys(retired.json.fields || {}), ['providerId']);
    // docs/spec.md, Clinical fields: clinical text is at most 4000 characters.
    const long = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: 'x'.repeat(4001) }));
    assert.strictEqual(long.status, 400, 'a reason over 4000 characters');
    assert.deepStrictEqual(Object.keys(long.json.fields || {}), ['reason']);

    const unknown = await call(users.lee, 'POST', '/referrals', referral('pat_nobody'));
    const foreign = await call(users.lee, 'POST', '/referrals', referral(patients.bo.id));
    assert.strictEqual(foreign.status, unknown.status, "another clinic's patient answers differently from an unknown one");
    assert.strictEqual(foreign.status, 400);
    assert.deepStrictEqual(foreign.json, unknown.json, "another clinic's patient answers differently from an unknown one");

    for (const p of [patients.mara, patients.tom]) {
      const list = await call(users.lee, 'GET', `/patients/${p.id}/referrals`);
      assert.strictEqual(list.status, 200, list.text);
      assert.strictEqual(list.json.total, 0, 'a refused referral was stored');
    }
  });
});
