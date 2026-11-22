'use strict';
// Functional (docs/spec.md, POST /admin/users/bulk-suspend): admins suspend many users at once; the answer counts the
// distinct users named and lists unknown ids once each, in order; the caller's own id answers 409 and changes
// nothing; the list has 1 to 50,000 strings and the body may be up to 4 MiB.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record } = require('./_svc.js');

const team = Array.from({ length: 5 }, (_, i) => record({ name: `Team ${i}`, email: `team${i}@customer.example.org`, status: i === 2 ? 'suspended' : 'active' }));

test('bulk suspension', async () => {
  await withService(async ({ tokens, api, lookUp }) => {
    const [a, b, c] = team.map((r) => r.user.id);
    const res = await api.bulkSuspend(tokens.ada, { ids: [a, 'usr_gone_1', b, a, 'usr_gone_2', 'usr_gone_1', c] });
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual({ suspended: res.json.suspended, notFound: res.json.notFound }, { suspended: 3, notFound: ['usr_gone_1', 'usr_gone_2'] });
    for (const i of [0, 1, 2]) {
      assert.strictEqual((await lookUp(team[i].user)).status, 'suspended');
      assert.strictEqual((await api.signIn(team[i].user.email, team[i].password)).status, 403, `team${i} still signs in`);
    }
    assert.strictEqual((await lookUp(team[3].user)).status, 'active');
    assert.strictEqual((await api.signIn(team[3].user.email, team[3].password)).status, 201);
  }, { users: team });
});

test("the caller's own id answers 409 and nothing changes", async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    const res = await api.bulkSuspend(tokens.ada, { ids: [team[3].user.id, staff.ada.user.id, team[4].user.id] });
    assert.strictEqual(res.status, 409, res.text);
    assert.strictEqual((await lookUp(team[3].user)).status, 'active');
    assert.strictEqual((await lookUp(team[4].user)).status, 'active');
    assert.strictEqual((await lookUp(staff.ada.user)).status, 'active');
  }, { users: team });
});

test('limits and roles', async () => {
  await withService(async ({ tokens, api, request, lookUp }) => {
    for (const body of [{}, { ids: [] }, { ids: 'usr_x' }, { ids: [1, 2] }, { ids: [team[0].user.id, null] }, { ids: Array.from({ length: 50_001 }, (_, i) => `usr_none_${i}`) }]) {
      const res = await api.bulkSuspend(tokens.ada, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 60)} answered ${res.status}`);
    }
    assert.strictEqual((await lookUp(team[0].user)).status, 'active');

    // 50,000 ids of 70 characters: about 3.6 MB, under the 4 MiB limit of this route.
    const many = Array.from({ length: 50_000 }, (_, i) => `usr_none_${String(i).padStart(6, '0')}_${'x'.repeat(54)}`);
    const big = await api.bulkSuspend(tokens.ada, { ids: many });
    assert.strictEqual(big.status, 200, `a 3.6 MB body answered ${big.status}`);
    assert.deepStrictEqual([big.json.suspended, big.json.notFound.length], [0, 50_000]);
    assert.deepStrictEqual(big.json.notFound.slice(0, 3), many.slice(0, 3));

    const tooBig = await request('POST', '/admin/users/bulk-suspend', { token: tokens.ada, body: JSON.stringify({ ids: [team[0].user.id], pad: 'x'.repeat(4.5 * 1024 * 1024) }) });
    assert.ok(tooBig.status === 413 || tooBig.reset, `a 4.5 MiB body answered ${tooBig.status}`);
    assert.strictEqual((await lookUp(team[0].user)).status, 'active');

    for (const token of [tokens.sam, tokens.mia]) assert.strictEqual((await api.bulkSuspend(token, { ids: [team[0].user.id] })).status, 403);
    assert.strictEqual((await api.bulkSuspend(undefined, { ids: [team[0].user.id] })).status, 401);
    assert.strictEqual((await lookUp(team[0].user)).status, 'active');
  }, { users: team });
});
