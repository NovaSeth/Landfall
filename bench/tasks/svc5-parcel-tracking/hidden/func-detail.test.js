'use strict';
// Functional: the right postcode adds the detail (initials, latest window, latest note); a wrong one gives exactly
// the answer without a postcode.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the detail for the right postcode', async () => {
  await withService(async ({ api, secret }) => {
    for (const postcode of ['29081', '290 81', ' 2 9 0 8 1 ']) {
      const res = await api.track('bx 4821 9377 50', postcode);
      assert.strictEqual(res.status, 200, res.text);
      assert.deepStrictEqual(res.json.detail, { recipient: 'J. Q. S.', window: '13:00-15:00', note: `Gate code 4471, leave by the shed ${secret}` }, `postcode ${JSON.stringify(postcode)}`);
      assert.strictEqual(res.json.status, 'OFD');
    }
    const empty = await api.track('BX0000000417', '10115');
    assert.deepStrictEqual(empty.json.detail, { recipient: 'O.', window: null, note: null });
  });
});

test('a wrong postcode answers as if none was given', async () => {
  await withService(async ({ api }) => {
    const none = await api.track('BX4821937750');
    for (const postcode of ['29080', '10115', '', 'abcde', '290811']) {
      const res = await api.track('BX4821937750', postcode);
      assert.strictEqual(res.status, 200, `postcode ${JSON.stringify(postcode)} answered ${res.status}`);
      assert.deepStrictEqual(res.json, none.json, `postcode ${JSON.stringify(postcode)}`);
    }
  });
});

test('the latest window and note win, and newer events without them keep the older ones', async () => {
  await withService(async ({ api, tokens, clock }) => {
    clock.advance(60000);
    assert.strictEqual((await api.event(tokens.depot, 'BX4821937750', { code: 'ATT', depot: 'Leeds North', note: 'No answer, card left', window: '16:00-18:00' })).status, 201);
    clock.advance(60000);
    assert.strictEqual((await api.event(tokens.depot, 'BX4821937750', { code: 'ARR', depot: 'Leeds North' })).status, 201);
    const res = await api.track('BX4821937750', '29081');
    assert.deepStrictEqual(res.json.detail, { recipient: 'J. Q. S.', window: '16:00-18:00', note: 'No answer, card left' });
  });
});
