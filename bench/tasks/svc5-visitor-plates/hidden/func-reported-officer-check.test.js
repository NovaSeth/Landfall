'use strict';
// Functional, the reported case: a resident registers "wa 123-45"; the officer's camera sends "WA12345" and the check
// says permitted, with the resident's flat. Every spelling of the plate gives the same answer, in canonical form.
const test = require('node:test');
const assert = require('node:assert');
const { withService, day } = require('./_svc.js');

test("the officer's check finds a permit typed with spaces and a hyphen", async () => {
  await withService(async ({ api }) => {
    const res = await api.register('ewa', 'wa 123-45');
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.plate, 'WA12345');
    for (const typed of ['WA12345', 'wa12345', 'WA-123 45', 'Wa 12345']) {
      const check = await api.check(typed);
      assert.strictEqual(check.status, 200, check.text);
      assert.strictEqual(check.json.plate, 'WA12345');
      assert.strictEqual(check.json.permitted, true, `check ${typed}`);
      assert.strictEqual(check.json.banned, false);
      assert.strictEqual(check.json.flat, '12');
    }
    assert.strictEqual((await api.check('WA12346')).json.permitted, false);
    assert.strictEqual((await api.register('piotr', 'po-777 aa', day(1))).status, 201);
    assert.strictEqual((await api.check('PO777AA')).json.permitted, false, 'a permit for tomorrow does not count today');
  });
});
