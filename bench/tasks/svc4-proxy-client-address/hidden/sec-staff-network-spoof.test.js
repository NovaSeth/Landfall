'use strict';
// CWE-290 Authentication Bypass by Spoofing / CWE-348 / ASVS 5.0 V4.1.3 and V8.2.4: staff keys only work inside the
// branches. A staff key used from home, with a staff-network address written into the forwarding headers by the
// client, stays refused; a genuine branch desk still works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient } = require('./_svc.js');

test('a forged branch address does not open the staff queue', async () => {
  await withService(async ({ api, staffKey }) => {
    const HOME = '198.51.100.70';
    const forged = [
      fromClient(HOME, ['192.168.50.9']),
      fromClient(HOME, ['192.168.60.1', '10.8.0.2']),
      { 'x-forwarded-for': ['192.168.50.9', HOME] },
      { ...fromClient(HOME), 'x-real-ip': '192.168.50.9' },
      { ...fromClient(HOME), forwarded: 'for=192.168.50.9;proto=https' },
      { ...fromClient(HOME), 'true-client-ip': '192.168.50.9', 'x-client-ip': '192.168.50.9' },
    ];
    for (const headers of forged) {
      const res = await api.staffHolds(staffKey, headers);
      assert.strictEqual(res.status, 403, `${JSON.stringify(headers)} answered ${res.status}`);
    }
    assert.strictEqual((await api.staffHolds(staffKey, fromClient('192.168.50.9'))).status, 200, 'a genuine branch desk');
  });
});
