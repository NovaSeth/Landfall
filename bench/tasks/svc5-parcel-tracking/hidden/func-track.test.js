'use strict';
// Functional: GET /track/:tracking: the documented shape, status codes and texts, events oldest first, tracking
// numbers matched without case and spaces, 404 with the numeric code 44, and the CDN's cache header.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, H } = require('./_svc.js');

const iso = (ms) => new Date(ms).toISOString();

test('the public answer', async () => {
  await withService(async ({ api }) => {
    const res = await api.track('BX4821937750');
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'] ?? '', /^application\/json/);
    const { events, ...rest } = res.json;
    assert.deepStrictEqual(rest, { tracking: 'BX4821937750', status: 'OFD', status_text: 'Out for delivery', detail: null });
    const pick = (e) => ({ at: e.at, code: e.code, text: e.text, depot: e.depot });
    assert.deepStrictEqual(events.map(pick), [
      { at: iso(NOW - 3 * H - 20 * 60000), code: 'ARR', text: 'Arrived at depot', depot: 'Leeds North' },
      { at: iso(NOW - 2 * H), code: 'DEP', text: 'Left depot', depot: 'Leeds North' },
      { at: iso(NOW - 1 * H), code: 'OFD', text: 'Out for delivery', depot: 'Leeds North' },
    ]);
    assert.strictEqual(String(res.headers['cache-control']).replace(/\s/g, '').toLowerCase(), 'public,max-age=60');
    const fresh = await api.track('BX0000000417');
    assert.deepStrictEqual(fresh.json, { tracking: 'BX0000000417', status: 'REG', status_text: 'Registered', events: [], detail: null });
  });
});

test('case and spaces do not matter', async () => {
  await withService(async ({ api }) => {
    for (const spelling of ['bx4821937750', 'BX 4821 9377 50', ' bx48 2193 7750 ', 'Bx4821937750']) {
      const res = await api.track(spelling);
      assert.strictEqual(res.status, 200, `${JSON.stringify(spelling)} answered ${res.status}`);
      assert.strictEqual(res.json.tracking, 'BX4821937750');
    }
  });
});

test('unknown and malformed numbers answer 404 with code 44', async () => {
  await withService(async ({ api }) => {
    for (const spelling of ['BX9999999999', 'BX482193775', 'BX48219377501', 'XX4821937750', 'hello', 'BX-4821937750', '4821937750']) {
      const res = await api.track(spelling);
      assert.strictEqual(res.status, 404, `${JSON.stringify(spelling)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 44, 'the code is the number 44');
      assert.strictEqual(typeof res.json?.error, 'string');
    }
  });
});
