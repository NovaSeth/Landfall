'use strict';
// Functional: lists and errors like the rest of the project. GET /me/pledges and GET /campaigns/:id/pledges page with
// page/per_page ({ items, page, per_page, total }, newest first, 422 naming the parameter); signing in is required
// (401 unauthenticated); unknown campaigns and pledges are 404 not-found; a closed campaign is 409 campaign-closed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, problemType, pointers } = require('./_svc.js');

test('my pledges page newest first', async () => {
  await withService(async ({ api, advance }) => {
    const ids = [];
    for (let i = 0; i < 23; i += 1) {
      const res = await api.pledge('lena');
      assert.strictEqual(res.status, 201, res.text);
      ids.push(res.json.id);
      advance(1000);
    }
    await api.pledge('jonas');
    const first = await api.mine('lena');
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.page, 1);
    assert.strictEqual(first.json.per_page, 20);
    assert.strictEqual(first.json.total, 23);
    assert.deepStrictEqual(first.json.items.map((p) => p.id), [...ids].reverse().slice(0, 20));
    const second = await api.mine('lena', '?page=2');
    assert.deepStrictEqual(second.json.items.map((p) => p.id), [...ids].reverse().slice(20));
    const small = await api.mine('lena', '?per_page=5&page=3');
    assert.deepStrictEqual(small.json.items.map((p) => p.id), [...ids].reverse().slice(10, 15));
    for (const query of ['?per_page=0', '?per_page=51', '?page=0', '?page=x']) {
      const res = await api.mine('lena', query);
      assert.strictEqual(res.status, 422, query);
      assert.strictEqual(problemType(res), 'validation');
      assert.ok(pointers(res).length > 0, query);
    }
    const all = await api.campaignPledges('fiona');
    assert.strictEqual(all.status, 200, all.text);
    assert.strictEqual(all.json.total, 24, 'fundraisers see every pledge of the campaign');
  });
});

test('errors are problem documents', async () => {
  await withService(async ({ api, request, pledgeBody, tokens }) => {
    for (const [method, path] of [['POST', '/campaigns/spring-2026/pledges'], ['GET', '/me/pledges'], ['GET', '/pledges/plg_x'], ['POST', '/pledges/plg_x/cancel']]) {
      const res = await request(method, path, method === 'POST' ? { body: pledgeBody('lena') } : {});
      assert.strictEqual(res.status, 401, `${method} ${path}`);
      assert.strictEqual(problemType(res), 'unauthenticated');
    }
    const unknown = await api.pledge('lena', pledgeBody('lena'), 'no-such-campaign');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(problemType(unknown), 'not-found');
    const closed = await api.pledge('lena', pledgeBody('lena'), 'winter-2025');
    assert.strictEqual(closed.status, 409, closed.text);
    assert.strictEqual(problemType(closed), 'campaign-closed');
    const missing = await request('GET', '/pledges/plg_doesnotexist', { token: tokens.lena });
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(problemType(missing), 'not-found');
  });
});
