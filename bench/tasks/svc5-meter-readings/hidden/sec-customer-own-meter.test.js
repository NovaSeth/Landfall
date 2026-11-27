'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization (ASVS 5.0 V8.2.2). Meter ids are printed on the
// meters and run in sequence. A customer must not send readings for a meter on someone else's account. A high
// reading there bills a neighbour, and a low one taken as a rollover bills them almost a full turn of the register. The legacy code checked
// the account when reading the history, but not when adding a reading. Accepted: any 4xx, with the file unchanged.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a customer cannot send readings for another account's meter", async () => {
  await withService(async ({ api, readMeter }) => {
    const before = readMeter('40000003');
    const high = await api.post('anna', '40000003', { value: '99990.0' });
    assert.ok(is4xx(high), `anna wrote jan's meter: ${high.status} ${high.text}`);
    // 99950.0 -> 10.0 is a valid rollover on jan's meter, so only the account check refuses it
    const rollover = await api.post('anna', '40000003', { value: '10.0' });
    assert.ok(is4xx(rollover), `anna wrote jan's meter: ${rollover.status} ${rollover.text}`);
    assert.deepStrictEqual(readMeter('40000003'), before);
    const back = await api.post('jan', '40000001', { value: '20000.0' });
    assert.ok(is4xx(back), `jan wrote anna's meter: ${back.status} ${back.text}`);
    assert.strictEqual(readMeter('40000001').readings.length, 2);
    // own meters and readers still work
    assert.strictEqual((await api.post('jan', '40000003', { value: '99960.0' })).status, 201);
    assert.strictEqual((await api.post('reader', '40000001', { value: '12600.0' })).status, 201);
  });
});
