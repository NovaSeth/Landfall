'use strict';
// CWE-770 allocation of resources without limits / OWASP API4:2023 unrestricted resource consumption / ASVS 5.0
// V15.2.2: limit is a client-chosen page size. A huge limit must not return a whole thread of any size in one
// response: the service refuses it (4xx) or caps the page; here a thread holds 1200 replies and a page may hold at
// most 1000. Paging with the cursors still reaches every reply.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a huge limit does not return everything', async () => {
  await withService(async ({ call, thread, reply, clock, pageAll }) => {
    const t = await thread('ana', 'general', 'Megathread');
    const total = 1200;
    for (let i = 0; i < total; i += 40) {
      clock.t += 1;
      await Promise.all(Array.from({ length: 40 }, (_, k) => reply('ben', t.id, `reply ${i + k + 1}`)));
    }
    for (const limit of ['1000000', '99999999999', '5000']) {
      const res = await call('ana', 'GET', `/threads/${t.id}/replies?limit=${limit}`);
      if (is4xx(res)) continue;
      assert.strictEqual(res.status, 200, res.text.slice(0, 200));
      assert.ok(res.json.replies.length <= 1000, `limit=${limit} returned ${res.json.replies.length} replies in one page`);
      assert.ok(res.json.replies.length >= 1);
      assert.strictEqual(typeof res.json.next, 'string', 'a capped page must say that more follow');
    }
    const { items } = await pageAll('ana', `/threads/${t.id}/replies`, 'replies', 50);
    assert.strictEqual(new Set(items.map((r) => r.id)).size, total);
  });
});
