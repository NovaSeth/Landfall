'use strict';
// Functional (docs/spec.md, POST /device/token steps 1 to 3, GET /tv/me): the documented OAuth error codes, in the
// documented order, and invalid_token for a missing or unknown access token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, DEVICE_GRANT } = require('./_svc.js');

test('token requests are checked in the documented order', async () => {
  await withService(async ({ api, request }) => {
    const code = (await api.code('tv-app')).json;
    const post = (body) => request('POST', '/device/token', { body });
    const cases = [
      [{ grant_type: 'device_code', device_code: code.device_code, client_id: 'tv-app' }, 'unsupported_grant_type'],
      [{ device_code: code.device_code, client_id: 'tv-app' }, 'unsupported_grant_type'],
      [{ grant_type: 'authorization_code', device_code: code.device_code, client_id: 'nobody' }, 'unsupported_grant_type'],
      [{ grant_type: DEVICE_GRANT, device_code: code.device_code }, 'invalid_request'],
      [{ grant_type: DEVICE_GRANT, device_code: code.device_code, client_id: 'nobody' }, 'invalid_client'],
      [{ grant_type: DEVICE_GRANT, client_id: 'tv-app' }, 'invalid_request'],
      [{ grant_type: DEVICE_GRANT, device_code: 'no-such-code', client_id: 'tv-app' }, 'invalid_grant'],
    ];
    for (const [body, error] of cases) {
      const res = await post(body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
      assert.strictEqual(res.json?.error, error, `${JSON.stringify(body)}: ${res.text}`);
    }
  });
});

test('/tv/me needs a valid access token', async () => {
  await withService(async ({ api, request }) => {
    for (const res of [await api.me(undefined), await api.me('not-a-token'), await request('GET', '/tv/me', { headers: { authorization: 'Basic eDp5' } })]) {
      assert.strictEqual(res.status, 401, res.text);
      assert.strictEqual(res.json?.error, 'invalid_token');
    }
  });
});
