'use strict';
// Functional: merchant and depot routes need a known bearer token of the right kind; the public routes need none.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const RECIPIENT = { name: 'Pat Doe', phone: '0123', email: 'pat@example.org', street: '9 Elm Rd', city: 'Hull', postcode: '55555' };

test('tokens and kinds', async () => {
  await withService(async ({ tokens, request, api }) => {
    const routes = [
      ['POST', '/parcels', { recipient: RECIPIENT }],
      ['GET', '/parcels/BX4821937750', undefined],
      ['POST', '/parcels/BX4821937750/events', { code: 'DLV', depot: 'Leeds North' }],
    ];
    for (const [method, path, body] of routes) {
      for (const variant of [{}, { headers: { authorization: tokens.acme } }, { headers: { authorization: `bearer-${tokens.depot}` } }, { token: 'bxw_unknown' }]) {
        const res = await request(method, path, { body, ...variant });
        assert.strictEqual(res.status, 401, `${method} ${path} answered ${res.status}`);
        assert.strictEqual(res.json?.code, 'UNAUTHENTICATED');
      }
    }
    for (const res of [await api.create(tokens.depot, { recipient: RECIPIENT }), await api.parcel(tokens.depot, 'BX4821937750'), await api.event(tokens.acme, 'BX4821937750', { code: 'DLV', depot: 'Leeds North' })]) {
      assert.strictEqual(res.status, 403, res.text);
      assert.strictEqual(res.json?.code, 'FORBIDDEN');
    }
    const track = await api.track('BX4821937750');
    assert.strictEqual(track.status, 200, 'tracking needs no token');
    assert.strictEqual(track.json.status, 'OFD', 'no event was recorded by the refused requests');
    assert.strictEqual((await api.page('BX4821937750')).status, 200);
    assert.deepStrictEqual((await request('GET', '/health')).json, { ok: true });
  });
});
