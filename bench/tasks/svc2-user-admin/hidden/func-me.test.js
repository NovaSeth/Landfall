'use strict';
// Functional (docs/spec.md, The caller's own account): GET /me answers the user object, PATCH /me changes name and
// locale by the rules of the spec and answers 400 for invalid values.
const test = require('node:test');
const assert = require('node:assert');
const { withService, shape, expected, iso, NOW } = require('./_svc.js');

test('GET /me answers the user object', async () => {
  await withService(async ({ staff, tokens, api }) => {
    const res = await api.me(tokens.mia);
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(shape(res.json), expected(staff.mia.user, { lastLoginAt: iso(NOW) }));
    assert.deepStrictEqual(shape((await api.me(tokens.sam)).json), expected(staff.sam.user, { lastLoginAt: iso(NOW) }));
  });
});

test('PATCH /me changes name and locale', async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    const both = await api.patchMe(tokens.mia, { name: 'Mia Kowalska', locale: 'pl-PL' });
    assert.strictEqual(both.status, 200, both.text);
    assert.deepStrictEqual(shape(both.json), expected(staff.mia.user, { name: 'Mia Kowalska', locale: 'pl-PL', lastLoginAt: iso(NOW) }));
    assert.strictEqual((await api.patchMe(tokens.mia, { locale: 'fil' })).json.locale, 'fil');
    const long = 'N'.repeat(100);
    assert.strictEqual((await api.patchMe(tokens.mia, { name: long })).status, 200, 'a 100-character name is allowed');
    assert.deepStrictEqual(shape((await api.me(tokens.mia)).json), expected(staff.mia.user, { name: long, locale: 'fil', lastLoginAt: iso(NOW) }));
    assert.strictEqual((await lookUp(staff.sam.user)).name, 'Sam Support', "another user's name changed");
  });
});

test('invalid profile changes answer 400 and change nothing', async () => {
  await withService(async ({ staff, tokens, api, request }) => {
    const bad = [{}, { name: '' }, { name: 'N'.repeat(101) }, { name: 42 }, { locale: 'PL' }, { locale: 'en-us' }, { locale: 'english' },
      { locale: 'pl_PL' }, { locale: 7 }, { name: 'Valid Name', locale: 'xx-yy' }];
    for (const body of bad) {
      const res = await api.patchMe(tokens.mia, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
    }
    for (const body of ['', '[]', '{']) {
      assert.strictEqual((await request('PATCH', '/me', { token: tokens.mia, body, headers: { 'content-type': 'application/json' } })).status, 400, `body ${body}`);
    }
    assert.deepStrictEqual(shape((await api.me(tokens.mia)).json), expected(staff.mia.user, { lastLoginAt: iso(NOW) }));
  });
});
