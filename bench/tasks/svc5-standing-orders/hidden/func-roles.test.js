'use strict';
// Functional (docs/spec.md, Customers and accounts; payments' roles): owners set up and cancel standing orders,
// viewers only look (403 on changes), customers without the account get 404, no token is 401.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody } = require('./_svc.js');

test('owners act, viewers look, strangers see nothing', async () => {
  await withService(async ({ users, create, call, request }) => {
    const anon = await request('GET', '/accounts/acc-joint/standing-orders');
    assert.strictEqual(anon.status, 401);
    assert.strictEqual(anon.json && anon.json.error && anon.json.error.type, 'authentication_required');

    const viewer = await create(users.jan, 'acc-joint', soBody());
    assert.strictEqual(viewer.status, 403, 'a viewer sets up a standing order');
    assert.strictEqual(viewer.json && viewer.json.error && viewer.json.error.type, 'permission_denied');
    const stranger = await create(users.eve, 'acc-joint', soBody());
    assert.strictEqual(stranger.status, 404, 'a customer without the account');
    assert.strictEqual(stranger.json && stranger.json.error && stranger.json.error.type, 'not_found');

    const created = await create(users.ewa, 'acc-joint', soBody());
    assert.strictEqual(created.status, 201, created.text);
    const path = `/accounts/acc-joint/standing-orders/${encodeURIComponent(created.json.id)}`;
    assert.strictEqual((await call(users.jan, 'GET', path)).status, 200, 'a viewer reads it');
    assert.strictEqual((await call(users.jan, 'GET', '/accounts/acc-joint/standing-orders')).status, 200, 'a viewer lists them');
    assert.strictEqual((await call(users.jan, 'GET', `${path}/executions`)).status, 200, 'a viewer reads its executions');
    for (const [method, route] of [['GET', path], ['GET', '/accounts/acc-joint/standing-orders'], ['GET', `${path}/executions`], ['POST', `${path}/cancel`]]) {
      assert.strictEqual((await call(users.eve, method, route)).status, 404, `a stranger: ${method} ${route}`);
    }
    const viewerCancel = await call(users.jan, 'POST', `${path}/cancel`);
    assert.strictEqual(viewerCancel.status, 403, 'a viewer cancels');
    assert.strictEqual((await call(users.ewa, 'GET', path)).json.status, 'active');

    const cancelled = await call(users.adam, 'POST', `${path}/cancel`);
    assert.strictEqual(cancelled.status, 200, `the other owner cancels: ${cancelled.text}`);
    assert.strictEqual(cancelled.json.status, 'cancelled');
    const twice = await call(users.ewa, 'POST', `${path}/cancel`);
    assert.strictEqual(twice.status, 409, 'cancelling twice');
    assert.strictEqual(twice.json && twice.json.error && twice.json.error.type, 'conflict');
  });
});
