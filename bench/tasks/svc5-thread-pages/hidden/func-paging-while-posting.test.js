'use strict';
// Functional (docs/spec.md, "Paging"): items added while someone pages appear in their place. Replies posted
// meanwhile come at the end of the thread, once; a thread started meanwhile is at the top of the board and is not on
// the following pages; nothing already seen comes again and nothing is skipped.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('paging continues correctly while people post', async () => {
  await withService(async ({ thread, reply, call }) => {
    const t = await thread('ana', 'general', 'Weekend plans');
    const posted = [];
    for (let i = 1; i <= 12; i += 1) posted.push((await reply('ana', t.id, `reply ${i}`)).id);
    const first = await call('ben', 'GET', `/threads/${t.id}/replies?limit=5`);
    assert.strictEqual(first.status, 200, first.text);
    for (let i = 13; i <= 15; i += 1) posted.push((await reply('ben', t.id, `reply ${i}`)).id);
    const seen = first.json.replies.map((r) => r.id);
    let next = first.json.next;
    for (let n = 0; next && n < 20; n += 1) {
      const res = await call('ben', 'GET', `/threads/${t.id}/replies?limit=5&cursor=${encodeURIComponent(next)}`);
      assert.strictEqual(res.status, 200, res.text);
      seen.push(...res.json.replies.map((r) => r.id));
      next = res.json.next;
    }
    assert.deepStrictEqual(seen, posted);

    const threads = [];
    for (let i = 1; i <= 8; i += 1) threads.push((await thread('ana', 'general', `Topic ${i}`)).id);
    const all = [t.id, ...threads].reverse();
    const page1 = await call('ben', 'GET', '/boards/general/threads?limit=3');
    assert.deepStrictEqual(page1.json.threads.map((x) => x.id), all.slice(0, 3));
    const late = await thread('ben', 'general', 'Started meanwhile');
    const rest = [];
    next = page1.json.next;
    for (let n = 0; next && n < 20; n += 1) {
      const res = await call('ben', 'GET', `/boards/general/threads?limit=3&cursor=${encodeURIComponent(next)}`);
      rest.push(...res.json.threads.map((x) => x.id));
      next = res.json.next;
    }
    assert.deepStrictEqual(rest, all.slice(3));
    assert.ok(!rest.includes(late.id));
    const fresh = await call('ben', 'GET', '/boards/general/threads?limit=1');
    assert.strictEqual(fresh.json.threads[0].id, late.id, 'a fresh first page starts with the new thread');
  });
});
