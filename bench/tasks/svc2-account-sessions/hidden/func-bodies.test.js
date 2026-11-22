'use strict';
// Functional (docs/spec.md, "Conventions"): on a route that takes a body, a missing body, invalid JSON, a JSON value
// that is not an object or a body over 16 KiB answers 400 (413 is accepted for the size), and the service keeps
// answering. The same body without the padding is accepted, so the size is what was refused.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('bad bodies are refused', async () => {
  await withService(async ({ request }) => {
    for (const path of ['/accounts', '/login', '/password-reset', '/password-reset/confirm']) {
      for (const body of ['{"email":', 'not json', '[1,2,3]', '"text"', 'null']) {
        const res = await request('POST', path, { body });
        assert.strictEqual(res.status, 400, `POST ${path} with ${body} answered ${res.status}`);
      }
      const empty = await request('POST', path);
      assert.strictEqual(empty.status, 400, `POST ${path} without a body answered ${empty.status}`);
    }

    const account = { email: 'big@example.com', name: 'Big', password: 'a long enough password' };
    const padded = JSON.stringify({ ...account, note: 'x'.repeat(17 * 1024) });
    const big = await request('POST', '/accounts', { body: padded });
    assert.ok(big.status === 400 || big.status === 413, `a 17 KiB body answered ${big.status}`);
    assert.strictEqual((await request('POST', '/accounts', { body: account })).status, 201, 'the same account without padding');
    assert.strictEqual((await request('GET', '/health')).status, 200);
  });
});
