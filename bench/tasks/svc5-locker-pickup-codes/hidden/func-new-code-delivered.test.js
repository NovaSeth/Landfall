'use strict';
// Functional (the request): a resident asks for a new code for their waiting parcel; it is sent to them through the
// notifier and opens the locker at the kiosk.
const test = require('node:test');
const assert = require('node:assert');
const { withService, newCodeFor } = require('./_svc.js');

test('the resident gets a fresh code that opens the locker', async () => {
  await withService(async (svc) => {
    const parcel = await svc.deposit('r-ana', 'L07');
    const { res, code, message } = await newCodeFor(svc, svc.ana, parcel, parcel.code);
    assert.ok(res.status >= 200 && res.status < 300, `new-code answered ${res.status}`);
    assert.strictEqual(message.to, 'r-ana');
    const opened = await svc.collect('L07', code);
    assert.strictEqual(opened.status, 200, `the new code did not open the locker: ${opened.status} ${opened.text}`);
    assert.strictEqual(opened.json.parcelId, parcel.id);
  });
});
