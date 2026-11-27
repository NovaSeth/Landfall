'use strict';
// Functional: depot scanners record events; the status follows the latest event; the input rules hold.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('recording events', async () => {
  await withService(async ({ tokens, api, clock }) => {
    clock.set(NOW + 5 * 60000);
    const arr = await api.event(tokens.depot2, 'bx 0000 0004 17', { code: 'ARR', depot: 'Berlin Mitte', gps: { lat: 52.52, lon: 13.405 } });
    assert.strictEqual(arr.status, 201, arr.text);
    assert.deepStrictEqual(arr.json, { tracking: 'BX0000000417', status: 'ARR' });
    clock.set(NOW + 65 * 60000);
    const ofd = await api.event(tokens.depot2, 'BX0000000417', { code: 'OFD', depot: 'Berlin Mitte', note: null, window: '09:00-11:00', gps: null });
    assert.deepStrictEqual(ofd.json, { tracking: 'BX0000000417', status: 'OFD' });
    const track = await api.track('BX0000000417');
    assert.strictEqual(track.json.status, 'OFD');
    assert.strictEqual(track.json.status_text, 'Out for delivery');
    assert.deepStrictEqual(track.json.events.map((e) => [e.at, e.code, e.text, e.depot]), [
      [new Date(NOW + 5 * 60000).toISOString(), 'ARR', 'Arrived at depot', 'Berlin Mitte'],
      [new Date(NOW + 65 * 60000).toISOString(), 'OFD', 'Out for delivery', 'Berlin Mitte'],
    ]);
    const merchant = await api.parcel(tokens.acme, 'BX0000000417');
    assert.deepStrictEqual(merchant.json.events, [
      { at: new Date(NOW + 5 * 60000).toISOString(), code: 'ARR', text: 'Arrived at depot', depot: 'Berlin Mitte' },
      { at: new Date(NOW + 65 * 60000).toISOString(), code: 'OFD', text: 'Out for delivery', depot: 'Berlin Mitte' },
    ]);
    for (const code of ['DEP', 'ATT', 'DLV', 'RTS']) {
      const res = await api.event(tokens.depot, 'BX0000000417', { code, depot: 'd'.repeat(60) });
      assert.deepStrictEqual(res.json, { tracking: 'BX0000000417', status: code });
    }
    assert.strictEqual((await api.track('BX0000000417')).json.status_text, 'Returned to sender');
  });
});

test('event rules', async () => {
  await withService(async ({ tokens, api }) => {
    const bad = [
      {}, { depot: 'X' }, { code: 'REG', depot: 'X' }, { code: 'LOST', depot: 'X' }, { code: 'arr', depot: 'X' },
      { code: 'ARR' }, { code: 'ARR', depot: '' }, { code: 'ARR', depot: 'd'.repeat(61) },
      { code: 'ARR', depot: 'X', note: 'n'.repeat(201) }, { code: 'ARR', depot: 'X', note: 5 },
      { code: 'OFD', depot: 'X', window: '9-11' }, { code: 'OFD', depot: 'X', window: 900 },
      { code: 'ARR', depot: 'X', gps: { lat: 91, lon: 0 } }, { code: 'ARR', depot: 'X', gps: { lat: 0, lon: -181 } },
      { code: 'ARR', depot: 'X', gps: { lat: '52', lon: 13 } }, { code: 'ARR', depot: 'X', gps: 'here' },
    ];
    for (const body of bad) {
      const res = await api.event(tokens.depot, 'BX0000000417', body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 80)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    assert.strictEqual((await api.event(tokens.depot, 'BX0000000417', { code: 'ARR', depot: 'X', note: 'n'.repeat(200) })).status, 201);
    const unknown = await api.event(tokens.depot, 'BX9999999999', { code: 'ARR', depot: 'X' });
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 44);
    assert.strictEqual((await api.track('BX0000000417')).json.events.length, 1);
  });
});
