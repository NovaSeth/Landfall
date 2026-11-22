'use strict';
// ASVS 5.0 V3.4.2 (Origin validated against an allowlist) / CWE-942 / CWE-183: an origin is allowed only when it is
// exactly one of the form's origins. Look-alikes that share a prefix or a suffix, another scheme or port, and the
// opaque origin "null" are other sites: posts get 403 and send nothing, and no answer (preflight included, whatever its status) grants
// them CORS access.
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID } = require('./_relay.js');

const LOOK_ALIKES = [
  'https://shop.example.evil.net',
  'https://shop.examplex.net',
  'https://evilshop.example',
  'https://evil.shop.example',
  'https://shop.example:8443',
  'http://shop.example',
  'https://www.shop.example.attacker.example',
  'null',
];

const grants = (res, origin) => res.headers['access-control-allow-origin'] === origin || res.headers['access-control-allow-origin'] === '*';

test('look-alike origins are refused', async () => {
  await withRelay(async ({ submit, request, sent }) => {
    for (const origin of LOOK_ALIKES) {
      const res = await submit(VALID, { headers: { origin } });
      assert.strictEqual(res.status, 403, `${origin}: answered ${res.status}`);
      assert.ok(!grants(res, origin), `${origin}: Access-Control-Allow-Origin ${res.headers['access-control-allow-origin']}`);
      const pre = await request('OPTIONS', '/f/shop-contact', { headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
      assert.ok(!grants(pre, origin), `${origin}: the preflight (${pre.status}) grants access with Access-Control-Allow-Origin ${pre.headers['access-control-allow-origin']}`);
    }
    assert.strictEqual(sent.length, 0, 'nothing is sent for a look-alike origin');
    const ok = await submit(VALID, { headers: { origin: 'https://shop.example' } });
    assert.strictEqual(ok.status, 200, 'the real origin still works');
    assert.strictEqual(ok.headers['access-control-allow-origin'], 'https://shop.example');
  });
});
