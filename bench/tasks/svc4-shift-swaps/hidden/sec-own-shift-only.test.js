'use strict';
// CWE-639 / ASVS 5.0 V8.2.2 (data-specific access): a swap gives away the requester's shift, so only the person a
// shift belongs to may offer it. Offering a colleague's shift, or "swapping" two other people's shifts, must be
// refused, and the shifts stay where they are.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('nobody can offer a shift that is not theirs', async () => {
  await withService(async ({ api, shift, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const c1 = await shift('cleo', 3);
    const attempts = [
      ['anna', { shiftId: c1, withShiftId: b1 }, "two other people's shifts"],
      ['anna', { shiftId: b1, withShiftId: a1 }, "ben's shift for anna's own"],
      ['ben', { shiftId: c1, withShiftId: a1 }, "cleo's shift for anna's"],
    ];
    for (const [name, body, what] of attempts) {
      const res = await api.propose(name, body);
      assert.ok(is4xx(res), `${name} offering ${what} answered ${res.status}`);
    }
    for (const name of ['ben', 'cleo', 'max']) {
      const list = await api.list(name);
      assert.deepStrictEqual(list.json?.items, [], `${name} sees a swap that should not exist`);
    }
    assert.deepStrictEqual([await assignee(a1), await assignee(b1), await assignee(c1)], ['u_anna', 'u_ben', 'u_cleo']);
  });
});
