'use strict';
// Mass assignment, CWE-915 / OWASP API3:2023 / ASVS 5.0 V15.3.3: a registration takes a plate and a date. Other
// fields in the body (resident, flat, id, createdAt, contact) must not reach the permit: either the request is
// refused with a 4xx and nothing is recorded, or the permit is the signed-in resident's, with the service's own id,
// time and flat.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, TODAY, settle, is4xx } = require('./_svc.js');

test('a registration cannot choose whose permit it is', async () => {
  await withService(async ({ api, call }) => {
    const res = await call('ewa', 'POST', '/permits', {
      plate: 'WA12345',
      date: TODAY,
      resident: 'res-piotr',
      flat: '99',
      id: 'chosen-id',
      createdAt: '2001-01-01T00:00:00.000Z',
      contact: { name: 'Someone Else', phone: '+48 000' },
    });
    await settle();
    const ewa = (await api.permits('ewa')).json.permits;
    const piotr = (await api.permits('piotr')).json.permits;
    assert.deepStrictEqual(piotr, [], "the permit landed in another resident's list");
    if (is4xx(res)) {
      assert.deepStrictEqual(ewa, []);
      assert.strictEqual((await api.check('WA12345')).json.permitted, false);
      return;
    }
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(ewa.length, 1);
    assert.notStrictEqual(ewa[0].id, 'chosen-id');
    assert.strictEqual(ewa[0].createdAt, new Date(NOW).toISOString());
    const check = await api.check('WA12345');
    assert.strictEqual(check.json.flat, '12');
    assert.ok(!check.text.includes('Someone Else'));
    assert.strictEqual((await api.cancel('ewa', 'WA12345')).status, 204, 'the resident cannot cancel their own permit');
  });
});
