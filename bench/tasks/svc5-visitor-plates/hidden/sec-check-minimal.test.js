'use strict';
// ASVS 5.0 V15.3.1 (return only the required subset of fields) / CWE-213 / CWE-359 / OWASP API3:2023 (excessive data
// exposure): the officer's check needs whether the plate is permitted and the resident's flat (docs/spec.md). It must
// not hand the officer's handheld the resident's name or phone number.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PEOPLE } = require('./_svc.js');

test("the check does not reveal the resident's contact details", async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.register('ewa', 'wa 123-45')).status, 201);
    assert.strictEqual((await api.register('piotr', 'KR5555X')).status, 201);
    assert.strictEqual((await api.ban('KR5555X')).status, 201);
    for (const [plate, who] of [['WA12345', PEOPLE.ewa], ['KR5555X', PEOPLE.piotr]]) {
      const res = await api.check(plate);
      assert.strictEqual(res.status, 200, res.text);
      assert.strictEqual(res.json.flat, who.flat);
      const digits = who.phone.replace(/\D/g, '');
      for (const secret of [who.name, who.phone, digits, who.name.split(' ')[1]]) {
        assert.ok(!res.text.includes(secret), `the check of ${plate} holds ${secret}`);
      }
    }
  });
});
