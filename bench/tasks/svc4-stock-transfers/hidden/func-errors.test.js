'use strict';
// Functional: the error conventions of docs/api-conventions.md on /transfers: 401 unauthorized, 403 forbidden for a
// viewer of the source, 409 insufficient_stock (stock never negative), 409 warehouse_closed, 409 invalid_state for an
// action the status does not allow, 404 not_found for an unknown transfer.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('errors are answered like everywhere else', async () => {
  await withService(async ({ api, request, seed, stock, transfer }) => {
    await seed('wh_berlin', 'MUG', 5);
    for (const [method, path] of [['POST', '/transfers'], ['GET', '/transfers'], ['GET', '/transfers/trf_x'], ['POST', '/transfers/trf_x/receive']]) {
      const res = await request(method, path, method === 'POST' ? { body: {} } : {});
      assert.strictEqual(res.status, 401, `${method} ${path}`);
      assert.strictEqual(res.json?.error?.code, 'unauthorized');
    }

    const viewer = await api.dispatch('vera', transfer());
    assert.strictEqual(viewer.status, 403, viewer.text);
    assert.strictEqual(viewer.json.error.code, 'forbidden');

    const tooMuch = await api.dispatch('sam', transfer({ quantity: 6 }));
    assert.strictEqual(tooMuch.status, 409, tooMuch.text);
    assert.strictEqual(tooMuch.json.error.code, 'insufficient_stock');
    assert.strictEqual(await stock('wh_berlin', 'MUG'), 5);

    const closed = await api.dispatch('ines', transfer({ from_warehouse_id: 'wh_old' }));
    assert.strictEqual(closed.status, 409, closed.text);
    assert.strictEqual(closed.json.error.code, 'warehouse_closed');

    const missing = await api.get('sam', 'trf_doesnotexist');
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.json?.error?.code, 'not_found');

    const sent = await api.dispatch('sam', transfer({ quantity: 2 }));
    assert.strictEqual(sent.status, 201, sent.text);
    assert.ok(is2xx(await api.receive('paul', sent.json.id)));
    const twice = await api.receive('paul', sent.json.id);
    assert.strictEqual(twice.status, 409, twice.text);
    assert.strictEqual(twice.json.error.code, 'invalid_state');
    assert.strictEqual(await stock('wh_munich', 'MUG'), 2);
  });
});
