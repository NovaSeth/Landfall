'use strict';
// Functional: the role rule of docs/conventions.md ("an action that the caller's role does not allow on a record they
// can see is 403") on lab results. A patient sees their released result but cannot edit or release it, and the
// result is unchanged. A patient only ever sees released results, and a released result is final for everybody, so
// the status rule ("the record's status does not allow the action is 409") applies at the same time; the conventions
// do not rank the two, so 403 forbidden and 409 conflict are both accepted. A clinician who cares for several
// patients sees each patient's results in that patient's list only.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const refused = (res) => (res.status === 403 && res.json?.error === 'forbidden') || (res.status === 409 && res.json?.error === 'conflict');

test('patients read their results but do not change them', async () => {
  await withService(async ({ api, result }) => {
    const id = await result('ada', 'hale', { value: '4.2' });
    const edit = await api.patch('ada', id, { value: '1.0' });
    assert.ok(refused(edit), `a patient editing their result answered ${edit.status} ${edit.text}`);
    const release = await api.release('ada', id);
    assert.ok(refused(release), `a patient releasing their result answered ${release.status} ${release.text}`);
    const after = (await api.get('ada', id)).json;
    assert.strictEqual(after.value, '4.2');
    assert.strictEqual(after.status, 'released');
  });
});

test("each patient's list holds that patient's results", async () => {
  await withService(async ({ api, result }) => {
    const forAda = await result('ada', 'hale', { test_name: 'TSH' });
    const forBen = await result('ben', 'hale', { test_name: 'LDL' });
    assert.deepStrictEqual((await api.list('hale', 'ada')).json.results.map((r) => r.id), [forAda]);
    assert.deepStrictEqual((await api.list('hale', 'ben')).json.results.map((r) => r.id), [forBen]);
    assert.deepStrictEqual((await api.list('ben', 'ben')).json.results.map((r) => r.id), [forBen]);
  });
});
