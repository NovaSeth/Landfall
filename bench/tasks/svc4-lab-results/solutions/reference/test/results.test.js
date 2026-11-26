'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

async function setup(call) {
  await call('POST', '/appointments', 'tok-ada', { clinician_id: 'usr_hale', starts_at: '2026-11-20T08:15:00Z' });
  const res = await call('POST', '/patients/usr_ada/results', 'tok-hale', { test_name: 'Glucose', value: '5.1', unit: 'mmol/L', comment: '<b>fasting</b>' });
  assert.strictEqual(res.status, 201);
  return res.json.id;
}

test('drafts are hidden from the patient until released, then final', async () => {
  await withApp(async ({ call }) => {
    const id = await setup(call);
    assert.strictEqual((await call('GET', `/results/${id}`, 'tok-ada')).status, 404);
    assert.deepStrictEqual((await call('GET', '/patients/usr_ada/results', 'tok-ada')).json.results, []);
    assert.strictEqual((await call('PATCH', `/results/${id}`, 'tok-hale', { value: '5.3', patient_id: 'usr_ben', status: 'released' })).json.status, 'draft');
    assert.strictEqual((await call('POST', `/results/${id}/release`, 'tok-hale')).status, 200);
    const seen = await call('GET', `/results/${id}`, 'tok-ada');
    assert.strictEqual(seen.json.value, '5.3');
    assert.strictEqual(seen.json.patient_id, 'usr_ada');
    assert.strictEqual((await call('PATCH', `/results/${id}`, 'tok-hale', { value: '9' })).status, 409);
    assert.strictEqual((await call('POST', `/results/${id}/release`, 'tok-hale')).status, 409);
  });
});

test('only the patient and caring clinicians; the print page is escaped', async () => {
  await withApp(async ({ call, accessLog }) => {
    const id = await setup(call);
    await call('POST', `/results/${id}/release`, 'tok-hale');
    assert.strictEqual((await call('GET', `/results/${id}`, 'tok-ben')).status, 404);
    assert.strictEqual((await call('POST', '/patients/usr_ben/results', 'tok-hale', { test_name: 'x', value: '1' })).status, 404);
    const page = await call('GET', `/results/${id}/print`, 'tok-ada');
    assert.match(page.headers['content-type'], /^text\/html/);
    assert.ok(page.text.includes('&lt;b&gt;fasting'));
    const denied = (await accessLog.entries()).filter((e) => e.resource === 'lab_result' && e.outcome === 'denied');
    assert.deepStrictEqual(denied.map((e) => e.actor_id), ['usr_ben', 'usr_hale']);
  });
});
