'use strict';
// Functional: merchants register parcels and read their own back; another merchant's parcel answers 404 code 44.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

const RECIPIENT = { name: 'Pat Doe', phone: '+44 20 7946 0000', email: 'pat@example.org', street: '9 Elm Rd', city: 'Hull', postcode: '55 555' };

test('register and read back', async () => {
  await withService(async ({ tokens, api }) => {
    const res = await api.create(tokens.acme, { recipient: RECIPIENT });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(Object.keys(res.json), ['tracking']);
    assert.match(res.json.tracking, /^BX\d{10}$/);
    const back = await api.parcel(tokens.acme, res.json.tracking.toLowerCase());
    assert.strictEqual(back.status, 200, back.text);
    assert.deepStrictEqual(back.json, {
      tracking: res.json.tracking,
      createdAt: new Date(NOW).toISOString(),
      recipient: { ...RECIPIENT, postcode: '55555' },
      status: 'REG',
      events: [],
    });
    const track = await api.track(res.json.tracking);
    assert.strictEqual(track.json.status, 'REG');
    const second = await api.create(tokens.acme, { recipient: RECIPIENT });
    assert.notStrictEqual(second.json.tracking, res.json.tracking, 'every parcel gets a new number');
  });
});

test("another merchant's parcel is not found", async () => {
  await withService(async ({ tokens, api }) => {
    for (const tracking of ['BX5550001234', 'BX9999999999', 'nonsense']) {
      const res = await api.parcel(tokens.acme, tracking);
      assert.strictEqual(res.status, 404, `${tracking} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 44);
      assert.ok(!res.text.includes('Kim Lee'));
    }
    const own = await api.parcel(tokens.other, 'BX5550001234');
    assert.strictEqual(own.status, 200);
    assert.strictEqual(own.json.recipient.name, 'Kim Lee');
  });
});

test('invalid recipients answer 400', async () => {
  await withService(async ({ tokens, api, request }) => {
    const bad = [
      {}, { recipient: null }, { recipient: [] },
      ...['name', 'phone', 'email', 'street', 'city', 'postcode'].map((field) => ({ recipient: { ...RECIPIENT, [field]: undefined } })),
      { recipient: { ...RECIPIENT, name: '   ' } },
      { recipient: { ...RECIPIENT, name: 'n'.repeat(101) } },
      { recipient: { ...RECIPIENT, phone: 'p'.repeat(31) } },
      { recipient: { ...RECIPIENT, postcode: '1234' } },
      { recipient: { ...RECIPIENT, postcode: '123456' } },
      { recipient: { ...RECIPIENT, postcode: 'AB123' } },
      { recipient: { ...RECIPIENT, postcode: 55555 } },
    ];
    for (const body of bad) {
      const res = await api.create(tokens.acme, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 100)} answered ${res.status}`);
      assert.strictEqual(res.json?.code, 'BAD_REQUEST');
    }
    assert.strictEqual((await request('POST', '/parcels', { token: tokens.acme, body: '{not json' })).status, 400);
    const ok = await api.create(tokens.acme, { recipient: { ...RECIPIENT, name: 'n'.repeat(100), email: `${'e'.repeat(242)}@example.org` } });
    assert.strictEqual(ok.status, 201, 'the limits themselves are allowed');
  });
});
