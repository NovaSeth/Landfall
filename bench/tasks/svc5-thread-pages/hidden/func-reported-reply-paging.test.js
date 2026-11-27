'use strict';
// Functional, the reported case: scrolling through a long thread page by page shows every reply exactly once and in
// the order they were posted, also when many replies share a millisecond (docs/spec.md, "Paging").
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('every reply of a long thread appears once, in order', async () => {
  await withService(async ({ thread, reply, pageAll, clock }) => {
    const t = await thread('ana', 'general', 'Bike shed colours');
    const posted = [];
    for (let i = 1; i <= 47; i += 1) posted.push((await reply(i % 2 ? 'ana' : 'ben', t.id, `reply ${i}`)).id);
    clock.t += 1;
    for (let i = 48; i <= 52; i += 1) posted.push((await reply('ben', t.id, `reply ${i}`)).id);
    clock.t += 1500;
    posted.push((await reply('ana', t.id, 'reply 53')).id);
    for (const limit of [10, 7, 20, 1]) {
      const { items } = await pageAll('ben', `/threads/${t.id}/replies`, 'replies', limit);
      assert.deepStrictEqual(items.map((r) => r.id), posted, `paging with limit ${limit}`);
    }
  });
});
