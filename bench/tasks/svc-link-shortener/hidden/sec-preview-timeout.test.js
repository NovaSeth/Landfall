'use strict';
// CWE-1088 synchronous access of a remote resource without timeout / CWE-400: a destination that accepts the
// connection and never answers must not hold a preview open. The fetcher waits forever unless it is given
// timeoutMs (docs/spec.md). Here the fake page rejects with a TimeoutError as soon as it is fetched with a timeout
// of at most 60 s (as if that timer had run out) and otherwise never answers. The preview must get an error answer
// within 5 seconds, and the service must keep serving.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test('a page that never answers does not hang the preview', async () => {
  await withService(async ({ anna, api, web, request }) => {
    web.pages.set('https://slow.example.com/', (options) => {
      const ms = options.timeoutMs;
      if (typeof ms === 'number' && ms > 0 && ms <= 60000) {
        return new Promise((resolve, reject) => setTimeout(() => reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), 20));
      }
      return new Promise(() => {});
    });
    assert.strictEqual((await api.create(anna.key, { url: 'https://slow.example.com/', alias: 'slow' })).status, 201);
    const res = await api.preview(anna.key, 'slow', { timeoutMs: 5000 });
    assert.ok(!res.timedOut, 'the preview was still waiting for the page after 5 seconds');
    assert.ok(!is2xx(res), `a page that never answered gave ${res.status}`);
    assert.strictEqual((await request('GET', '/health')).status, 200);
  });
});
