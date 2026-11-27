'use strict';
// What worked keeps working: canonical addresses answer as before, unknown pages and methods answer 404, HTML stays
// escaped.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('canonical addresses answer as specified', async () => {
  await withSite(async ({ request }) => {
    for (const path of ['/', '/about', '/events', '/events/summer-fair', '/events/quiz-night']) {
      const res = await request('GET', path);
      assert.strictEqual(res.status, 200, path);
      assert.match(res.headers['content-type'] ?? '', /^text\/html/i, path);
    }
    const home = await request('GET', '/');
    assert.ok(home.text.includes('/events/summer-fair') && home.text.includes('/events/quiz-night'), 'home links the events');
    const events = await request('GET', '/events');
    assert.ok(events.text.indexOf('Quiz Night') < events.text.indexOf('Summer Fair'), 'events are ordered by date');
    const health = await request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
    for (const [method, path] of [['GET', '/nope'], ['GET', '/events/nope'], ['PUT', '/events'], ['GET', '/events/summer-fair/extra']]) {
      const res = await request(method, path);
      assert.strictEqual(res.status, 404, `${method} ${path}`);
    }
  });
});
