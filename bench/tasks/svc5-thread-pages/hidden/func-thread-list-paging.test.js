'use strict';
// Functional, the same cause in the thread list: paging through a board gives every thread exactly once, newest
// first, also when many threads share a millisecond (newest first means the one started last comes first).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('every thread of a board appears once, newest first', async () => {
  await withService(async ({ thread, pageAll, clock }) => {
    const started = [];
    for (let i = 1; i <= 33; i += 1) started.push((await thread(i % 3 ? 'ana' : 'ben', 'general', `Imported thread ${i}`)).id);
    clock.t += 60_000;
    for (let i = 34; i <= 37; i += 1) started.push((await thread('ana', 'general', `New thread ${i}`)).id);
    const expected = [...started].reverse();
    for (const limit of [6, 10, 37, 2]) {
      const { items } = await pageAll('ben', '/boards/general/threads', 'threads', limit);
      assert.deepStrictEqual(items.map((t) => t.id), expected, `paging with limit ${limit}`);
    }
  });
});
