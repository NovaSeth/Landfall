'use strict';
// Cache-poisoned denial of service (docs/spec.md: an error answers the request that caused it; ASVS 5.0 V16.5.3 and
// V15.2.2): an error caused by one request's bad input (an unsupported lang, a bad token, an over-long or odd
// Accept-Language) must never be what the next normal visitor gets.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('errors are not served to the next visitor', async () => {
  await withService(async ({ api, members }) => {
    assert.strictEqual((await api.get('/timetable?lang=xx')).status, 400);
    assert.strictEqual((await api.get('/timetable', 'lt_bogus')).status, 401);
    assert.strictEqual((await api.get('/classes/c-mon-lane', 'lt_bogus')).status, 401);
    await api.get('/timetable', undefined, { 'accept-language': `${'x'.repeat(2000)}` });
    await api.get('/classes/c-mon-lane', undefined, { 'accept-language': ';;;,,,q=abc' });

    for (const [path, token] of [['/timetable', undefined], ['/classes/c-mon-lane', undefined], ['/timetable', members.ben], ['/classes/c-mon-lane', members.ben]]) {
      const res = await api.get(path, token);
      assert.strictEqual(res.status, 200, `${path}${token ? ' (signed in)' : ''} answered ${res.status} after a bad request`);
      assert.strictEqual(res.json.lang, 'en');
    }
  });
});
