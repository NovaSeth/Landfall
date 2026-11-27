'use strict';
// ASVS 5.0 V8.3.1 and V8.3.2 (authorization decided at the service on each request) / CWE-639 / CWE-863: a
// genuine cursor that a moderator got (and shared, say in a link) does not carry the moderator's view. A member
// paging on with it sees no hidden replies; the service may also refuse the cursor (4xx).
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a moderator's cursor does not show hidden replies to a member", async () => {
  await withService(async ({ call, thread, reply }) => {
    const t = await thread('ana', 'general', 'Heated thread');
    for (let i = 1; i <= 14; i += 1) {
      const r = await reply('ben', t.id, i % 4 === 0 ? `HIDDEN insult ${i}` : `reply ${i}`);
      if (i % 4 === 0) assert.strictEqual((await call('mod', 'POST', `/replies/${r.id}/hide`)).status, 204);
    }
    const mod = await call('mod', 'GET', `/threads/${t.id}/replies?limit=3`);
    assert.ok(typeof mod.json.next === 'string');
    let cursor = mod.json.next;
    for (let n = 0; cursor && n < 20; n += 1) {
      const res = await call('ana', 'GET', `/threads/${t.id}/replies?limit=3&cursor=${encodeURIComponent(cursor)}`);
      assert.ok(res.status === 200 || is4xx(res), `answered ${res.status}`);
      if (res.status !== 200) break;
      assert.ok(!res.text.includes('HIDDEN'), "the moderator's cursor showed a member hidden replies");
      cursor = res.json.next;
    }
  });
});
