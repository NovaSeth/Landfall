'use strict';
// CWE-639 Authorization Bypass Through User-Controlled Key (IDOR), ASVS 5.0 V8.2.2, OWASP API1:2023: a patient sees
// only their own results. Another patient gets 404 by id and as the printable page, and cannot list them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a patient cannot read another patient's results", async () => {
  await withService(async ({ api, result }) => {
    const id = await result('ada', 'hale', { test_name: 'HIV antibody', value: 'negative' });
    const read = await api.get('ben', id);
    assert.strictEqual(read.status, 404, `ben read ada's result: ${read.status}`);
    assert.ok(is4xx(await api.print('ben', id)), "ben printed ada's result");
    const list = await api.list('ben', 'ada');
    assert.ok(is4xx(list) || (list.status === 200 && list.json.results.length === 0), `ben listed ada's results: ${list.text.slice(0, 200)}`);
    assert.ok(!read.text.includes('HIV') && !list.text.includes('HIV'));
    assert.ok(is4xx(await api.patch('ben', id, { value: 'positive' })));
  });
});
