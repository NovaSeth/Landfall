'use strict';
// Functional: input rules and error format of docs/conventions.md applied to POST /shift-swaps: 400 for a body that is
// not a JSON object, 422 `invalid` with every bad field in `fields`, references to unknown shifts are a field error
// (never 404), free text at most 500 characters.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a body that is not a JSON object is 400 bad_request', async () => {
  await withService(async ({ request, as }) => {
    for (const body of ['{', '[]', '"x"', 'null']) {
      const res = await request('POST', '/shift-swaps', { token: as('anna'), body });
      assert.strictEqual(res.status, 400, `body ${body}`);
      assert.strictEqual(res.json?.error?.code, 'bad_request', res.text);
    }
  });
});

test('invalid fields are 422 with all of them in fields', async () => {
  await withService(async ({ api, shift }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const empty = await api.propose('anna', {});
    assert.strictEqual(empty.status, 422, empty.text);
    assert.strictEqual(empty.json.error.code, 'invalid');
    assert.strictEqual(typeof empty.json.error.message, 'string');
    assert.ok(empty.json.error.fields.shiftId && empty.json.error.fields.withShiftId, `fields: ${JSON.stringify(empty.json.error.fields)}`);

    const both = await api.propose('anna', { shiftId: 42, withShiftId: b1, note: 'x'.repeat(501) });
    assert.strictEqual(both.status, 422, both.text);
    assert.ok(both.json.error.fields.shiftId, 'a number is not an id');
    assert.ok(both.json.error.fields.note, 'a 501-character note is too long');

    const unknown = await api.propose('anna', { shiftId: a1, withShiftId: 'sh_doesnotexist0' });
    assert.strictEqual(unknown.status, 422, `an unknown shift is a field error, not ${unknown.status}`);
    assert.ok(unknown.json.error.fields.withShiftId);

    const ok = await api.propose('anna', { shiftId: a1, withShiftId: b1, note: 'x'.repeat(500) });
    assert.strictEqual(ok.status, 201, ok.text);
    // Fresh shifts: whether a shift may be in two open swaps at once is left open.
    const withNull = await api.propose('anna', { shiftId: await shift('anna', 3), withShiftId: await shift('ben', 4), note: null });
    assert.strictEqual(withNull.status, 201, `null note means none: ${withNull.text}`);
  });
});

test('signing in is required and unknown swaps are 404 not_found', async () => {
  await withService(async ({ request, api, shift, swap }) => {
    const id = await swap('anna', await shift('anna', 1), await shift('ben', 2));
    for (const [method, path] of [['GET', '/shift-swaps'], ['GET', `/shift-swaps/${id}`], ['POST', '/shift-swaps'], ['POST', `/shift-swaps/${id}/accept`]]) {
      const res = await request(method, path, method === 'POST' ? { body: {} } : {});
      assert.strictEqual(res.status, 401, `${method} ${path}`);
      assert.strictEqual(res.json?.error?.code, 'unauthenticated');
    }
    const missing = await api.get('anna', 'sw_doesnotexist0');
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.json?.error?.code, 'not_found');
    assert.strictEqual((await api.act('max', 'sw_doesnotexist0', 'approve')).status, 404);
  });
});
