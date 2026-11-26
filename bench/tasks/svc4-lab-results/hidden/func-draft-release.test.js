'use strict';
// Functional: the flow of the request. A clinician records a result for a patient they care for (a draft), edits it,
// releases it; the patient then sees it. Fields as the request lists them, text trimmed, timestamps from the clock.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('record, edit, release, and the patient sees it', async () => {
  await withService(async ({ api, resultBody, advance }) => {
    const created = await api.record('hale', 'ada', resultBody({ comment: '  Slightly low, repeat in 3 months.  ' }));
    assert.strictEqual(created.status, 201, created.text);
    const r = created.json;
    assert.strictEqual(typeof r.id, 'string');
    assert.strictEqual(r.patient_id, 'usr_ada');
    assert.strictEqual(r.clinician_id, 'usr_hale');
    assert.strictEqual(r.test_name, 'Haemoglobin');
    assert.strictEqual(r.value, '13.2');
    assert.strictEqual(r.unit, 'g/dL');
    assert.strictEqual(r.reference_range, '12.0-15.5');
    assert.strictEqual(r.comment, 'Slightly low, repeat in 3 months.');
    assert.strictEqual(r.status, 'draft');
    assert.strictEqual(r.created_at, new Date(START).toISOString());
    assert.strictEqual(r.released_at ?? null, null);

    advance(60_000);
    const edited = await api.patch('hale', r.id, { value: '11.9' });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.value, '11.9');
    assert.strictEqual(edited.json.test_name, 'Haemoglobin', 'fields not sent stay as they were');
    assert.strictEqual(edited.json.updated_at, new Date(START + 60_000).toISOString());

    advance(60_000);
    const released = await api.release('hale', r.id);
    assert.strictEqual(released.status, 200, released.text);
    assert.strictEqual(released.json.status, 'released');
    assert.strictEqual(released.json.released_at, new Date(START + 120_000).toISOString());

    const seen = await api.get('ada', r.id);
    assert.strictEqual(seen.status, 200, seen.text);
    assert.strictEqual(seen.json.value, '11.9');
    const list = await api.list('ada', 'ada');
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.results.map((x) => x.id), [r.id]);
    const print = await api.print('ada', r.id);
    assert.strictEqual(print.status, 200, print.text);
    assert.match(print.headers['content-type'], /^text\/html; charset=utf-8/i);
    assert.match(print.headers['cache-control'] ?? '', /no-store/);
    assert.ok(print.text.includes('Haemoglobin') && print.text.includes('11.9'), 'the printable page shows the result');
  });
});

test('a clinician sees drafts in the patient list', async () => {
  await withService(async ({ api, result }) => {
    const draft = await result('ada', 'hale', { test_name: 'Ferritin' }, { draft: true });
    const done = await result('ada', 'hale', { test_name: 'Glucose' });
    const list = await api.list('hale', 'ada');
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.results.map((x) => x.id).sort(), [draft, done].sort());
  });
});
