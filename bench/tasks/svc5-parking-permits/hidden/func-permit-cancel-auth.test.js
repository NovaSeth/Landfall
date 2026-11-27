'use strict';
// Functional: GET /permits/:permitNo (no PIN), DELETE (204, repeatable, stops validity at once), 404s, and 401
// UNAUTHENTICATED on the staff routes while the kiosk route takes no token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err, containsPin } = require('./_svc.js');

test('read and cancel a permit', async () => {
  await withService(async ({ api }) => {
    const issued = (await api.issue({ plate: 'EL 4711', zone: 'B', months: 2 })).json;
    const res = await api.get(issued.permitNo);
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, { permitNo: 'P000001', reg_no: 'EL4711', zone: 'B', validFrom: '2026-03-02', valid_until: '2026-05-01', feeCents: 5000, status: 'active' });
    assert.ok(!containsPin(res.text, issued.pin), 'the PIN is shown again');
    const gone = await api.cancel('P000001');
    assert.strictEqual(gone.status, 204);
    assert.strictEqual(gone.text, '');
    assert.strictEqual((await api.get('P000001')).json.status, 'cancelled');
    assert.strictEqual((await api.cancel('P000001')).status, 204);
    assert.deepStrictEqual(err(await api.check({ plate: 'EL4711', zone: 'B' })), [404, 'NO_PERMIT']);
    assert.deepStrictEqual((await api.list('B')).json.count, 0);
    assert.deepStrictEqual(err(await api.get('P000002')), [404, 'NO_SUCH_PERMIT']);
    assert.deepStrictEqual(err(await api.cancel('P000002')), [404, 'NO_SUCH_PERMIT']);
    assert.deepStrictEqual(err(await api.get('whatever')), [404, 'NO_SUCH_PERMIT']);
  });
});

test('staff routes need a token; the kiosk does not', async () => {
  await withService(async ({ api, req }) => {
    const { permitNo, pin } = (await api.issue({ plate: 'EL1', zone: 'A', months: 1 })).json;
    const calls = [
      ['POST', '/permits', { plate: 'EL2', zone: 'A', months: 1 }],
      ['GET', `/permits/${permitNo}`],
      ['DELETE', `/permits/${permitNo}`],
      ['POST', '/officer/checks', { plate: 'EL1', zone: 'A' }],
      ['GET', '/officer/permits?zone=A'],
    ];
    for (const [method, path, body] of calls) {
      assert.deepStrictEqual(err(await req(method, path, { body })), [401, 'UNAUTHENTICATED'], `${method} ${path}`);
      assert.deepStrictEqual(err(await req(method, path, { body, token: 'pp_forged' })), [401, 'UNAUTHENTICATED'], `${method} ${path} forged`);
    }
    assert.strictEqual((await api.get(permitNo)).json.status, 'active');
    const renewed = await req('POST', '/kiosk/renewals', { body: { permitNo, pin, months: 1 } });
    assert.strictEqual(renewed.status, 200, renewed.text);
  });
});
