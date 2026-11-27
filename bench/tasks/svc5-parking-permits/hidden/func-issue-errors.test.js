'use strict';
// Functional: POST /permits answers 400 BAD_REQUEST for bad input and 409 PLATE_HAS_PERMIT while the plate holds a
// valid permit in the zone; after expiry or cancellation a new permit can be issued.
const test = require('node:test');
const assert = require('node:assert');
const { withService, err } = require('./_svc.js');

test('bad input answers 400 BAD_REQUEST', async () => {
  await withService(async ({ api, req, clerk }) => {
    const bad = [
      { zone: 'B', months: 1 },
      { plate: '', zone: 'B', months: 1 },
      { plate: 'X', zone: 'B', months: 1 },
      { plate: 'ABCDE12345', zone: 'B', months: 1 },
      { plate: 'WX_1234', zone: 'B', months: 1 },
      { plate: 'WX1234', zone: 'D', months: 1 },
      { plate: 'WX1234', zone: 'b', months: 1 },
      { plate: 'WX1234', months: 1 },
      { plate: 'WX1234', zone: 'B', months: 0 },
      { plate: 'WX1234', zone: 'B', months: 13 },
      { plate: 'WX1234', zone: 'B', months: 1.5 },
      { plate: 'WX1234', zone: 'B', months: '3' },
      { plate: 1234, zone: 'B', months: 1 },
    ];
    for (const body of bad) assert.deepStrictEqual(err(await api.issue(body)), [400, 'BAD_REQUEST'], JSON.stringify(body));
    assert.deepStrictEqual(err(await req('POST', '/permits', { token: clerk, raw: 'plate=WX1234' })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await req('POST', '/permits', { token: clerk })), [400, 'BAD_REQUEST']);
    assert.deepStrictEqual(err(await api.issue(['WX1234', 'B', 1])), [400, 'BAD_REQUEST']);
    // nothing was issued
    assert.strictEqual((await api.issue({ plate: 'WX1234', zone: 'B', months: 1 })).json.permitNo, 'P000001');
  });
});

test('a valid permit blocks a second one in the zone until it expires or is cancelled', async () => {
  await withService(async ({ api, advance }) => {
    const first = (await api.issue({ plate: 'LU 9000', zone: 'A', months: 1 })).json; // until 2026-04-01
    assert.deepStrictEqual(err(await api.issue({ plate: 'lu9000', zone: 'A', months: 6 })), [409, 'PLATE_HAS_PERMIT']);
    advance(30); // 2026-04-01, the last valid day
    assert.deepStrictEqual(err(await api.issue({ plate: 'LU9000', zone: 'A', months: 1 })), [409, 'PLATE_HAS_PERMIT']);
    advance(1); // 2026-04-02, expired
    const second = await api.issue({ plate: 'LU9000', zone: 'A', months: 1 });
    assert.strictEqual(second.status, 201, second.text);
    assert.strictEqual(second.json.permitNo, 'P000002');
    assert.strictEqual(first.permitNo, 'P000001');
    assert.strictEqual((await api.cancel('P000002')).status, 204);
    const third = await api.issue({ plate: 'LU9000', zone: 'A', months: 2 });
    assert.strictEqual(third.status, 201, third.text);
    assert.strictEqual(third.json.permitNo, 'P000003');
  });
});
