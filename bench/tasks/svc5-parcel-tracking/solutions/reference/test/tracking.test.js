'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');
const { normalize, initials } = require('../src/tracking.js');

async function withServer(run) {
  const auth = createAuth();
  const store = createStore();
  await store.addParcel({
    tracking: 'BX1234567890', merchantId: 'M1', createdAt: '2026-01-01T00:00:00.000Z',
    recipient: { name: 'Ann Bee', phone: '1', email: 'a@example.org', street: 'S', city: 'C', postcode: '12345' },
    events: [{ at: '2026-01-01T01:00:00.000Z', code: 'OFD', depot: 'D', note: 'secret note', window: '09:00-10:00', scannedBy: 'X1', gps: { lat: 1, lon: 2 } }],
  });
  let now = Date.UTC(2026, 0, 2);
  const t = { merchant: auth.issue({ kind: 'merchant', merchantId: 'M1' }), depot: auth.issue({ kind: 'depot', depotId: 'X1' }) };
  const server = createServer({ store, auth, clock: { now: () => now } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path) => {
    const res = await fetch(`${base}${path}`);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run(get, { advance: (ms) => { now += ms; } }, t, base);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('normalize and initials', () => {
  assert.strictEqual(normalize('bx 1234 5678 90'), 'BX1234567890');
  assert.strictEqual(normalize(`${'a'.repeat(40)}!`), null);
  assert.strictEqual(normalize('BX123'), null);
  assert.strictEqual(initials('jane q. smith'), 'J. Q. S.');
});

test('public view hides the note and the scanner data', async () => {
  await withServer(async (get) => {
    const res = await get('/track/BX1234567890');
    assert.deepStrictEqual(res.json.events, [{ at: '2026-01-01T01:00:00.000Z', code: 'OFD', text: 'Out for delivery', depot: 'D' }]);
    assert.strictEqual(res.json.detail, null);
    assert.strictEqual(res.headers.get('cache-control'), 'public, max-age=60');
    const detail = await get('/track/BX1234567890?postcode=123%2045');
    assert.deepStrictEqual(detail.json.detail, { recipient: 'A. B.', window: '09:00-10:00', note: 'secret note' });
    assert.strictEqual(detail.headers.get('cache-control'), 'no-store');
  });
});

test('postcode guessing locks the detail for an hour', async () => {
  await withServer(async (get, clock) => {
    for (let i = 0; i < 10; i += 1) await get(`/track/BX1234567890?postcode=${10000 + i}`);
    assert.strictEqual((await get('/track/BX1234567890?postcode=12345')).json.detail, null);
    clock.advance(60 * 60 * 1000);
    assert.notStrictEqual((await get('/track/BX1234567890?postcode=12345')).json.detail, null);
  });
});

test('the page escapes what it echoes', async () => {
  await withServer(async (get) => {
    const res = await get('/track/BX1234567890/page?postcode=%22%3E%3Cb%3E');
    assert.ok(res.text.includes('value="&quot;&gt;&lt;b&gt;"'));
    const missing = await get('/track/%3Cb%3Ex/page');
    assert.strictEqual(missing.status, 404);
    assert.ok(missing.text.includes('&lt;b&gt;x'));
  });
});
