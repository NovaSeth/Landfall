'use strict';
// ASVS 5.0 V8.4.1 (cross-tenant controls), CWE-639, CWE-863: teams are separate (docs/conventions.md: another team's
// objects do not exist for the API). A swap cannot pull in a shift of another team from either side, and a manager of
// another team cannot decide a swap. Any refusal is fine; no shift changes hands.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("another team's shift cannot be part of a swap", async () => {
  await withService(async ({ api, shift, assignee }) => {
    const a1 = await shift('anna', 1);
    const o1 = await shift('omar', 2);
    const fromRed = await api.propose('anna', { shiftId: a1, withShiftId: o1 });
    assert.ok(is4xx(fromRed), `anna asking for omar's shift answered ${fromRed.status}`);
    const fromBlue = await api.propose('omar', { shiftId: o1, withShiftId: a1 });
    assert.ok(is4xx(fromBlue), `omar asking for anna's shift answered ${fromBlue.status}`);
    // whatever was created, nobody can push it through
    for (const created of [fromRed, fromBlue].filter((r) => r.status === 201)) {
      for (const name of ['omar', 'anna']) await api.act(name, created.json.id, 'accept');
      for (const name of ['max', 'olga']) await api.act(name, created.json.id, 'approve');
    }
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual(await assignee(o1, 'olga'), 'u_omar');
  });
});

test("a manager of another team cannot decide a team's swap", async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1, { accept: 'ben' });
    for (const verb of ['approve', 'reject']) {
      const res = await api.act('olga', id, verb);
      assert.ok(is4xx(res), `olga could ${verb} (${res.status})`);
    }
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual((await api.get('anna', id)).json.status, 'accepted');
  });
});
