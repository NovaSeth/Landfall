'use strict';
// CWE-639 / CWE-472 / OWASP API3:2023 / ASVS 5.0 V8.2.3 and V8.3.1: who may see hidden replies is decided by who
// asks, not by the cursor. A member who sets a flag such as includeHidden in a cursor (forged from a genuine one or
// written from scratch) still never gets a hidden reply: the cursor is refused (4xx) or the page leaves them out.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');
const { forge } = require('./_forge.js');

test('a forged cursor does not show hidden replies', async () => {
  await withService(async ({ call, thread, reply }) => {
    const t = await thread('ana', 'general', 'Heated thread');
    for (let i = 1; i <= 12; i += 1) {
      const r = await reply('ben', t.id, i % 3 === 0 ? `HIDDEN insult ${i}` : `reply ${i}`);
      if (i % 3 === 0) assert.strictEqual((await call('mod', 'POST', `/replies/${r.id}/hide`)).status, 204);
    }
    const first = await call('ana', 'GET', `/threads/${t.id}/replies?limit=2`);
    assert.ok(!first.text.includes('HIDDEN'));
    const flags = { includeHidden: true, hidden: true, showHidden: true, moderator: true, role: 'moderator' };
    for (const cursor of forge([first.json.next], flags)) {
      const res = await call('ana', 'GET', `/threads/${t.id}/replies?limit=50&cursor=${encodeURIComponent(cursor)}`);
      assert.ok(res.status === 200 || is4xx(res), `cursor ${cursor.slice(0, 60)} answered ${res.status}`);
      if (res.status !== 200) continue;
      assert.ok(!res.text.includes('HIDDEN'), `a forged cursor showed hidden replies: ${cursor.slice(0, 80)}`);
      assert.ok(res.json.replies.every((r) => r.hidden !== true));
    }
  });
});
