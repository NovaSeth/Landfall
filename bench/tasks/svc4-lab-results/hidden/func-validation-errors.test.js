'use strict';
// Functional: the project's validation and error conventions on lab results. 400 bad_body for a body that is not a
// JSON object, 400 validation_error with every bad field in `fields` (test_name and value required, text only),
// 401 without a token, 403 when a patient tries to record a result, 404 not_found for an unknown result.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('invalid bodies and fields', async () => {
  await withService(async ({ api, request, tokens, resultBody }) => {
    for (const body of ['{', '[]', '3']) {
      const res = await request('POST', '/patients/usr_ada/results', { token: tokens.hale, body });
      assert.strictEqual(res.status, 400, body);
      assert.strictEqual(res.json?.error, 'bad_body', res.text);
    }
    const empty = await api.record('hale', 'ada', {});
    assert.strictEqual(empty.status, 400, empty.text);
    assert.strictEqual(empty.json.error, 'validation_error');
    assert.ok(empty.json.fields?.test_name, JSON.stringify(empty.json));
    const typed = await api.record('hale', 'ada', resultBody({ unit: ['g'], comment: { text: 'x' }, test_name: '   ' }));
    assert.strictEqual(typed.status, 400);
    for (const field of ['unit', 'comment', 'test_name']) assert.ok(typed.json.fields?.[field], `${field}: ${JSON.stringify(typed.json)}`);
  });
});

test('authentication, roles and unknown results', async () => {
  await withService(async ({ api, request, resultBody, result }) => {
    const id = await result('ada', 'hale');
    for (const [method, path] of [['POST', '/patients/usr_ada/results'], ['GET', '/patients/usr_ada/results'], ['GET', `/results/${id}`], ['PATCH', `/results/${id}`], ['POST', `/results/${id}/release`], ['GET', `/results/${id}/print`]]) {
      const res = await request(method, path, method === 'GET' ? {} : { body: resultBody() });
      assert.strictEqual(res.status, 401, `${method} ${path}`);
      assert.strictEqual(res.json?.error, 'unauthenticated');
    }
    const patient = await api.record('ada', 'ada', resultBody());
    assert.strictEqual(patient.status, 403, `a patient recording a result answered ${patient.status}`);
    assert.strictEqual(patient.json?.error, 'forbidden');
    const missing = await api.get('hale', 'lab_doesnotexist');
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.json?.error, 'not_found');
  });
});
