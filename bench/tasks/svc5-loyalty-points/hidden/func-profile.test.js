'use strict';
// Functional: PATCH /v1/members/:memberNo edits displayName and marketingOptIn, keeps what is not given, validates
// both, and answers with the documented profile shape. Only the member themselves may edit.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('editing the profile', async () => {
  await withService(async ({ tokens, api }) => {
    const name = await api.profile(tokens.anna, 'M000101', { displayName: 'Anna K.' });
    assert.strictEqual(name.status, 200, name.text);
    assert.deepStrictEqual(name.json, { member_no: 'M000101', displayName: 'Anna K.', tier: 'green', marketingOptIn: false, joinedAt: '2024-03-01T08:00:00.000Z' });
    const opt = await api.profile(tokens.anna, 'M000101', { marketingOptIn: true });
    assert.strictEqual(opt.status, 200, opt.text);
    assert.strictEqual(opt.json.displayName, 'Anna K.', 'a field that is not given keeps its value');
    assert.strictEqual(opt.json.marketingOptIn, true);
    const both = await api.profile(tokens.anna, 'M000101', { displayName: 'A'.repeat(40), marketingOptIn: false });
    assert.strictEqual(both.status, 200, '40 characters are fine');
    const none = await api.profile(tokens.anna, 'M000101', {});
    assert.strictEqual(none.status, 200);
    assert.strictEqual(none.json.displayName, 'A'.repeat(40));
  });
});

test('invalid profile bodies answer 400 and change nothing', async () => {
  await withService(async ({ tokens, api, request }) => {
    const bad = [{ displayName: '' }, { displayName: 'A'.repeat(41) }, { displayName: 42 }, { marketingOptIn: 'yes' }, { marketingOptIn: 1 }, { displayName: 'Ok', marketingOptIn: null }];
    for (const body of bad) {
      const res = await api.profile(tokens.anna, 'M000101', body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 60)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    for (const raw of ['', 'nope', '[]', '"x"']) {
      assert.strictEqual((await request('PATCH', '/v1/members/M000101', { token: tokens.anna, body: raw })).status, 400, raw);
    }
    const check = await api.profile(tokens.anna, 'M000101', {});
    assert.strictEqual(check.json.displayName, 'Anna');
    assert.strictEqual(check.json.marketingOptIn, false);
  });
});

test('only the member themselves may edit', async () => {
  await withService(async ({ tokens, api }) => {
    for (const token of [tokens.jan, tokens.staff, tokens.till]) {
      const res = await api.profile(token, 'M000101', { displayName: 'Mallory' });
      assert.strictEqual(res.status, 403);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    assert.strictEqual((await api.profile(tokens.anna, 'M000101', {})).json.displayName, 'Anna');
  });
});
