'use strict';
// ASVS 5.0 V15.3.1 and V8.2.3 (field-level access) / CWE-209 / CWE-359: a ban's reason is for the admins' own records
// (docs/spec.md) and may describe people. A resident whose registration is refused because the plate is banned learns
// that it is refused, not why: the answer is a 403 that does not contain the reason.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const REASON = 'Owner threatened the caretaker of flat 12, police report 2026/1187';

test('a refused registration does not reveal the ban reason', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.ban('KR 5555X', REASON)).status, 201);
    for (const typed of ['KR5555X', 'kr 5555-x']) {
      const res = await api.register('ewa', typed);
      assert.strictEqual(res.status, 403, `registering ${typed} answered ${res.status}`);
      for (const part of [REASON, 'police report', '2026/1187', 'caretaker']) {
        assert.ok(!res.text.includes(part), `the refusal holds "${part}"`);
      }
    }
    assert.strictEqual((await api.bans()).json.bans[0].reason, REASON, 'the admin still sees the reason');
  });
});
