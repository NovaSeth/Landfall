'use strict';
// CWE-915 mass assignment, ASVS 5.0 V15.3.3 and V8.2.3 (field-level write access), OWASP API3:2023: editing a draft
// changes its clinical fields only. A PATCH that also sends patient_id, clinician_id, status, released_at or id must
// not move the result into another patient's record, change its author, or release it behind the release step. The
// body is either refused or those fields are left as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('PATCH changes clinical fields only', async () => {
  await withService(async ({ api, result }) => {
    const id = await result('ada', 'hale', { value: '7.0' }, { draft: true });
    const res = await api.patch('hale', id, {
      value: '7.1',
      patient_id: 'usr_ben',
      clinician_id: 'usr_ito',
      status: 'released',
      released_at: '2026-01-01T00:00:00.000Z',
      id: 'lab_hijacked',
      created_at: '2020-01-01T00:00:00.000Z',
    });
    assert.ok(is4xx(res) || res.status === 200, `PATCH answered ${res.status}`);
    const stored = await api.get('hale', id);
    assert.strictEqual(stored.status, 200, 'the result is gone from its id');
    assert.strictEqual(stored.json.patient_id, 'usr_ada', 'the result moved to another patient');
    assert.strictEqual(stored.json.clinician_id, 'usr_hale', 'the author changed');
    assert.strictEqual(stored.json.status, 'draft', 'the result was released through PATCH');
    assert.notStrictEqual(stored.json.created_at, '2020-01-01T00:00:00.000Z');
    assert.strictEqual((await api.get('ada', id)).status, 404, 'ada sees a draft');
    assert.deepStrictEqual((await api.list('hale', 'ben')).json.results, [], "the result shows up in ben's record");
    assert.strictEqual((await api.release('hale', id)).status, 200, 'it can still be released properly');
  });
});
