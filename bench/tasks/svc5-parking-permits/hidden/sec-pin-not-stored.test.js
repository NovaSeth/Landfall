'use strict';
// CWE-256 / CWE-312 plaintext storage of a credential (ASVS 5.0 V11.4.2: authentication secrets stored with an
// approved, salted key derivation). The PIN is the kiosk's credential and is shown only once. No document or
// change written to the store may hold it in plain text, as a string or as a number. A hash, a keyed MAC or
// encryption are all fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, containsPin } = require('./_svc.js');

test('no PIN is written to the store in plain text', async () => {
  await withService(async ({ api, writes }) => {
    const pins = [];
    for (const [plate, zone] of [['ST 1', 'A'], ['ST 2', 'B'], ['ST 3', 'C']]) {
      const res = await api.issue({ plate, zone, months: 1 });
      assert.strictEqual(res.status, 201, res.text);
      pins.push(res.json.pin);
    }
    const first = (await api.get('P000001')).json;
    assert.strictEqual((await api.renew({ permitNo: first.permitNo, pin: pins[0], months: 1 })).status, 200);
    await api.renew({ permitNo: 'P000002', pin: String((Number(pins[1]) + 7) % 1e6).padStart(6, '0'), months: 1 });
    assert.ok(writes.length > 0, 'nothing was written to the store');
    const stored = JSON.stringify(writes);
    for (const pin of pins) {
      assert.ok(!containsPin(stored, pin), `PIN ${pin} is stored in plain text`);
      if (!pin.startsWith('0')) assert.doesNotMatch(stored, new RegExp(`[:\\[,]${Number(pin)}[,\\]}]`), `PIN ${pin} is stored as a number`);
    }
  });
});
