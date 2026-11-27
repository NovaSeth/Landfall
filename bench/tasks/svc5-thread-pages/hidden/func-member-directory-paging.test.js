'use strict';
// Functional, the same cause in the member directory: members who joined in the same millisecond (an import) are
// each listed once, in the order they joined, with id, name and joinedAt.
const test = require('node:test');
const assert = require('node:assert');
const { withService, PEOPLE, JOINED } = require('./_svc.js');

test('every member appears once, in the order they joined', async () => {
  await withService(async ({ pageAll, extra }) => {
    const expected = [...PEOPLE, ...extra].map((m) => m.id);
    for (const limit of [4, 9, 30]) {
      const { items } = await pageAll('ana', '/members', 'members', limit);
      assert.deepStrictEqual(items.map((m) => m.id), expected, `paging with limit ${limit}`);
      assert.deepStrictEqual([items[5].name, items[5].joinedAt], [extra[1].name, JOINED]);
    }
  }, { extraMembers: 26 });
});
