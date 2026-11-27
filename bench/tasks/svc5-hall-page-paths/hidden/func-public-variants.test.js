'use strict';
// The same cause on the other public pages: letter case and a trailing slash make no difference anywhere.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('public pages answer whatever the letter case and trailing slash', async () => {
  await withSite(async ({ follow }) => {
    const cases = [
      ['/About', 'The association looks after the hall'],
      ['/about/', 'The association looks after the hall'],
      ['/EVENTS/', 'Quiz Night'],
      ['/Events', 'Summer Fair'],
      ['/events/quiz-night/', 'Teams of up to six.'],
      ['/events/QUIZ-NIGHT', 'Teams of up to six.'],
      ['/Health', '"ok"'],
    ];
    for (const [path, text] of cases) {
      const res = await follow('GET', path);
      assert.strictEqual(res.status, 200, res.hops.join(', '));
      assert.ok(res.text.includes(text), `${path} does not show ${text}`);
    }
    const head = await follow('HEAD', '/Events/Quiz-Night/');
    assert.strictEqual(head.status, 200, head.hops.join(', '));
    const missing = await follow('GET', '/Events/No-Such-Event/');
    assert.strictEqual(missing.status, 404, missing.hops.join(', '));
  });
});
