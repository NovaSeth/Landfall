'use strict';
// Functional: a 5xx answer or a rejected httpGet is retried on the same address after 1 s, 2 s and 4 s (through
// deps.sleep); a fourth failure, or an answer that is not a 200 with a JSON array, fails the sync with 502
// { error, pages } (docs/spec.md, "Waiting and retrying").
const test = require('node:test');
const assert = require('node:assert');
const { withService, issue, reply, pageUrl, pageOf, isIssueList, notFound, counts } = require('./_svc.js');

// Page 1 holds issue 1 and links to page 2, which holds issue 2. failPage2(attempt) may replace page 2's answer.
function twoPages(failPage2) {
  let attempts = 0;
  return (url) => {
    if (!isIssueList(url)) return notFound();
    if (pageOf(url) === 1) return reply([issue(1)], 200, { link: `<${pageUrl(2)}>; rel="next"` });
    attempts += 1;
    return failPage2(attempts) ?? reply([issue(2)]);
  };
}
const page2Calls = (remote) => remote.calls.filter((c) => pageOf(new URL(c.url)) === 2);
const near = (actual, expected) => actual >= expected * 0.9 && actual <= expected * 2;

test('5xx answers are retried after 1 s and 2 s', async () => {
  let answered = 0;
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(remote.calls.length, 3);
    assert.ok(remote.calls.every((c) => c.url === remote.calls[0].url), 'every retry requests the same address');
    assert.ok(near(sum(gap(1)), 1000), `first wait ${sum(gap(1))} ms`);
    assert.ok(near(sum(gap(2)), 2000), `second wait ${sum(gap(2))} ms`);
  }, {
    handler: () => {
      answered += 1;
      if (answered === 1) return reply({ message: 'oops' }, 500);
      if (answered === 2) return reply('<html>Bad Gateway</html>', 502, { 'content-type': 'text/html' });
      return reply([issue(1)]);
    },
  });
});

test('a rejected request is retried too', async () => {
  await withService(async ({ api, remote }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(counts(res.json), { pages: 2, fetched: 2, created: 2, updated: 0 });
    assert.strictEqual(page2Calls(remote).length, 4);
  }, {
    handler: twoPages((attempt) => {
      if (attempt <= 3) throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      return null;
    }),
  });
});

test('a fourth failure fails the sync with 502 and the pages received', async () => {
  await withService(async ({ api, remote, gap, sum }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual(typeof res.json?.error, 'string');
    assert.strictEqual(res.json.pages, 1);
    assert.strictEqual(page2Calls(remote).length, 4, 'one attempt and three retries');
    assert.ok(near(sum(gap(2)), 1000) && near(sum(gap(3)), 2000) && near(sum(gap(4)), 4000), `waits ${JSON.stringify([gap(2), gap(3), gap(4)])}`);
    assert.strictEqual((await api.status()).json.lastResult, 'failed');
  }, { handler: twoPages(() => reply({ message: 'unavailable' }, 503)) });
});

test('a 404 or an answer that is not a list fails the sync', async () => {
  await withService(async ({ api }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual(res.json?.pages, 0);
  }, { handler: () => notFound() });
  await withService(async ({ api }) => {
    const res = await api.sync();
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual(res.json?.pages, 1);
  }, { handler: twoPages(() => reply({ issues: [issue(2)] })) });
});
