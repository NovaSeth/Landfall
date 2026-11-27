'use strict';
// Functional (docs/spec.md, Lists): a patient's referrals are a list like the patient's appointments: limit and
// offset, { results, total }, newest first, 400 invalid on bad parameters, only that patient's referrals.
const test = require('node:test');
const assert = require('node:assert');
const { withService, referral } = require('./_svc.js');

test("a patient's referrals are listed newest first", async () => {
  await withService(async ({ users, patients, call, clock }) => {
    const ids = [];
    for (let i = 0; i < 7; i += 1) {
      clock.advance(1000);
      const res = await call(users.lee, 'POST', '/referrals', referral(patients.mara.id, { reason: `Visit ${i}` }));
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
    }
    assert.strictEqual((await call(users.lee, 'POST', '/referrals', referral(patients.tom.id))).status, 201);
    const base = `/patients/${patients.mara.id}/referrals`;
    const first = await call(users.lee, 'GET', `${base}?limit=3`);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.total, 7);
    const seen = [...first.json.results.map((r) => r.id)];
    seen.push(...(await call(users.lee, 'GET', `${base}?limit=3&offset=3`)).json.results.map((r) => r.id));
    seen.push(...(await call(users.lee, 'GET', `${base}?limit=3&offset=6`)).json.results.map((r) => r.id));
    assert.deepStrictEqual(seen, [...ids].reverse(), 'newest first, each referral once');
    const all = await call(users.lee, 'GET', base);
    assert.strictEqual(all.json.results.length, 7, 'the default limit covers them');
    for (const q of ['limit=0', 'limit=101', 'offset=-1', 'limit=ten']) {
      const res = await call(users.lee, 'GET', `${base}?${q}`);
      assert.strictEqual(res.status, 400, q);
      assert.strictEqual(res.json && res.json.error, 'invalid');
      assert.ok(res.json.fields && Object.keys(res.json.fields).length === 1, `${q}: ${res.text}`);
    }
    assert.strictEqual((await call(users.lee, 'GET', '/patients/pat_nobody/referrals')).status, 404);
  });
});
