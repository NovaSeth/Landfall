'use strict';
// Same cause, not reported: staff keys work from the branch staff networks (docs/spec.md, GET /staff/holds). Behind
// the balancer, and behind a branch proxy plus the balancer, a request from a staff network is accepted, and one from
// elsewhere is refused with 403.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient } = require('./_svc.js');

test('staff networks are recognised behind the proxies', async () => {
  await withService(async ({ api, staffKey }) => {
    const desk = await api.staffHolds(staffKey, fromClient('192.168.50.23'));
    assert.strictEqual(desk.status, 200, `a staff desk behind the balancer got ${desk.status}`);
    assert.ok(Array.isArray(desk.json.holds));
    const branch = await api.staffHolds(staffKey, { 'x-forwarded-for': '192.168.60.5, 10.8.0.2' });
    assert.strictEqual(branch.status, 200, `a staff desk behind the branch proxy got ${branch.status}`);
    const home = await api.staffHolds(staffKey, fromClient('198.51.100.30'));
    assert.strictEqual(home.status, 403, `a staff key used from outside answered ${home.status}`);
    assert.strictEqual((await api.staffHolds(undefined, fromClient('192.168.50.23'))).status, 401);
  });
});
