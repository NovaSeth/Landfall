'use strict';
// CWE-770 Allocation of Resources Without Limits / OWASP API4:2023: cache keys must come from the values a response
// really depends on, not from raw request text. 1,500 requests with made-up query parameters, Accept-Language
// values and class ids must not create more than a few dozen cache entries (the portal has 3 languages and
// 4 classes), and must not push real pages out.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

test('made-up request details do not grow the cache', async () => {
  await withService(async ({ api, cache, members }) => {
    const junk = () => crypto.randomBytes(12).toString('hex');
    for (let i = 0; i < 500; i += 1) {
      await api.get(`/timetable?utm=${junk()}&x=${i}`);
      await api.get(`/classes/c-tue-tech?ref=${junk()}`, undefined, { 'accept-language': `x-${junk()}, de;q=0.${(i % 9) + 1}` });
      await api.get(`/classes/c-${junk()}`);
    }
    await api.get('/dashboard', members.ania);
    assert.ok(cache.size() <= 40, `the cache holds ${cache.size()} entries after 1,500 junk requests`);
    const tt = await api.get('/timetable?lang=pl');
    assert.strictEqual(tt.json.classes[0].name, 'Pływanie torowe');
  });
});
