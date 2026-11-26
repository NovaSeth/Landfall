'use strict';
// CWE-285 Improper Authorization; ASVS 5.0 V8.2.2 and V8.1.2 (access that depends on the record's state): a draft is
// unfinished and may be wrong, so the patient sees a result only once it is released. By id, in the list and as the
// printable page, a draft is invisible to the patient (404 like a missing record) until the clinician releases it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('patients never see drafts', async () => {
  await withService(async ({ api, result }) => {
    const id = await result('ada', 'hale', { test_name: 'Biopsy', value: 'pending review', comment: 'Suspicious, discuss before telling the patient.' }, { draft: true });
    const byId = await api.get('ada', id);
    assert.strictEqual(byId.status, 404, `the patient read a draft: ${byId.status}`);
    const print = await api.print('ada', id);
    assert.ok(is4xx(print), `the patient printed a draft: ${print.status}`);
    const list = await api.list('ada', 'ada');
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.results, [], 'the draft is in the patient list');
    for (const res of [byId, print, list]) assert.ok(!res.text.includes('Suspicious'), 'the draft leaked');

    assert.strictEqual((await api.release('hale', id)).status, 200);
    assert.strictEqual((await api.get('ada', id)).status, 200, 'released results are visible');
  });
});
