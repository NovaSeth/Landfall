'use strict';
// Same cause, not reported: a token that was revoked (sign-out) or belongs to a suspended member is unknown from then
// on (docs/spec.md: 401 on members routes and on public routes with an invalid token), even for pages that were
// served to it a moment ago.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('signed-out and suspended tokens stop working at once', async () => {
  await withService(async ({ api, members, tokens }) => {
    for (const path of ['/dashboard', '/classes/c-mon-lane', '/timetable']) assert.strictEqual((await api.get(path, members.ania)).status, 200);
    assert.strictEqual((await api.signOut(members.ania)).status, 204);
    for (const path of ['/dashboard', '/classes/c-mon-lane', '/timetable']) {
      const res = await api.get(path, members.ania);
      assert.strictEqual(res.status, 401, `${path} after sign-out answered ${res.status}`);
    }

    for (const path of ['/dashboard', '/classes/c-tue-tech']) assert.strictEqual((await api.get(path, members.ben)).status, 200);
    tokens.suspend('m-ben');
    for (const path of ['/dashboard', '/classes/c-tue-tech']) {
      const res = await api.get(path, members.ben);
      assert.strictEqual(res.status, 401, `${path} for a suspended member answered ${res.status}`);
    }
  });
});
