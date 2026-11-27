'use strict';
// CWE-362 race condition on a business limit (ASVS 5.0 V2.3.2, V15.4.2). A member with four loans who asks for
// four more copies at the same moment (the app retries, or two devices) must end with five active loans, not eight.
// The store is slowed down as a database over a network would be.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('the five-loan limit holds under simultaneous checkouts', async () => {
  await withService(async ({ anna, desk, as }) => {
    for (const b of ['B1001', 'B1002', 'B1003', 'B1004']) assert.strictEqual((await as(anna).checkout(b)).status, 201);
    const tries = await Promise.all([
      as(anna).checkout('B1005'),
      as(anna).checkout('B1006'),
      as(desk).checkout('B1007', { memberId: 'M-anna' }),
      as(anna).checkout('B1008'),
    ]);
    const statuses = tries.map((t) => t.status).sort();
    assert.deepStrictEqual(statuses, [201, 422, 422, 422], `answers: ${statuses.join(', ')}`);
    assert.strictEqual((await as(anna).list()).json.count, 5);
  }, { wrapStore: slow });
});
