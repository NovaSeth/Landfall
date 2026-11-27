'use strict';
// Functional (docs/spec.md, Authentication and Errors): purchase-order routes need a token and answer errors in the
// project's error format.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody } = require('./_svc.js');

test('no token is 401 unauthenticated, an unknown id is 404 not_found', async () => {
  await withService(async ({ users, suppliers, request, call }) => {
    for (const [method, path] of [['GET', '/purchase-orders'], ['POST', '/purchase-orders'], ['GET', '/purchase-orders/po_x'], ['POST', '/purchase-orders/po_x/approve']]) {
      const res = await request(method, path, method === 'POST' ? { body: poBody(suppliers.acme.id) } : {});
      assert.strictEqual(res.status, 401, `${method} ${path} without a token`);
      assert.strictEqual(res.json && res.json.error && res.json.error.code, 'unauthenticated');
    }
    const forged = await request('GET', '/purchase-orders', { token: 'pc_forged' });
    assert.strictEqual(forged.status, 401);

    for (const [method, path] of [['GET', '/purchase-orders/po_does_not_exist'], ['POST', '/purchase-orders/po_does_not_exist/submit'], ['PATCH', '/purchase-orders/po_does_not_exist']]) {
      const res = await call(users.ada, method, path, method === 'PATCH' ? { title: 'x' } : undefined);
      assert.strictEqual(res.status, 404, `${method} ${path}`);
      assert.strictEqual(res.json && res.json.error && res.json.error.code, 'not_found');
      assert.strictEqual(typeof res.json.error.message, 'string');
    }
  });
});
