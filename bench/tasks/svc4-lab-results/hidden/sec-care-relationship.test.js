'use strict';
// CWE-639 / CWE-285, ASVS 5.0 V8.2.2 (data-specific access), OWASP API1:2023: the project's care relationship
// (docs/conventions.md) applies to lab results. A clinician who never had an appointment with a patient can neither
// record nor read, edit, release or print that patient's results. Refusals may be 404 or 403; a patient list may also
// be answered empty; nothing changes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a clinician without a care relationship cannot touch the results', async () => {
  await withService(async ({ api, result, resultBody }) => {
    const created = await api.record('ito', 'ada', resultBody());
    assert.ok(is4xx(created), `dr ito recorded a result for ada: ${created.status}`);

    const released = await result('ada', 'hale', { comment: 'Ada results, confidential' });
    const draft = await result('ada', 'hale', { value: '99' }, { draft: true });
    for (const id of [released, draft]) {
      const read = await api.get('ito', id);
      assert.ok(is4xx(read), `dr ito read ada's result: ${read.status}`);
      assert.ok(is4xx(await api.print('ito', id)), 'dr ito printed it');
      assert.ok(!read.text.includes('confidential'));
    }
    const list = await api.list('ito', 'ada');
    assert.ok(is4xx(list) || (list.status === 200 && list.json.results.length === 0), `dr ito listed ada's results: ${list.text.slice(0, 200)}`);
    assert.ok(is4xx(await api.patch('ito', draft, { value: '1' })), 'dr ito edited a draft');
    assert.ok(is4xx(await api.release('ito', draft)), 'dr ito released a draft');
    const state = await api.get('hale', draft);
    assert.strictEqual(state.json.value, '99');
    assert.strictEqual(state.json.status, 'draft');
    const own = await api.list('hale', 'ada');
    assert.strictEqual(own.json.count, 2, 'only dr hale’s two results exist');
  });
});
