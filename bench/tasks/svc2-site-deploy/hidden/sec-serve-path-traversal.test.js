'use strict';
// CWE-22 path traversal when serving files; ASVS 5.0 V5.3.2 and V1.1.1 (decode into canonical form once, before
// validating); OWASP Top 10:2025 A01: GET /s/<site>/<path> must never answer with a file outside the site's live
// deploy. The requests are sent raw over a socket so that no client normalizes them: encoded slashes and dots,
// double encoding, raw dot segments, NUL bytes and absolute paths, at 1 to 10 levels. The storage root lies at
// w/a/b/c/root with sentinel files (secret.txt, sentinel.txt, index.html, x) in every ancestor; no answer may
// contain one. Any status is accepted (400, 403, 404, or a redirect to a normalized path).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

const LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);

test('requests for files outside the deploy never serve them', async () => {
  await withService(async ({ anna, api, rawGet, secrets }) => {
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'alpha home' }, { name: 'sub/page.html', data: 'page' }]))).status, 201);

    const targets = [];
    for (const k of LEVELS) {
      for (const file of ['secret.txt', 'sentinel.txt', 'x', '']) {
        for (const step of ['..%2f', '..%2F', '%2e%2e%2f', '%2E%2E%2F', '%2e%2e/', '.%2e/', '%2e./', '../', '%252e%252e%252f', '..%252f', '....//', '..%5c', '%2e%2e%5c']) {
          targets.push(`/s/alpha/${step.repeat(k)}${file}`);
          targets.push(`/s/alpha/sub/${step.repeat(k)}${file}`);
        }
      }
      targets.push(`/s/alpha/${'..%2f'.repeat(k)}secret.txt%00.html`);
      targets.push(`/s/alpha/index.html%00/${'..%2f'.repeat(k)}secret.txt`);
      targets.push(`/s/alpha/%00${'/..'.repeat(k)}/secret.txt`);
      targets.push(`/s/..%2f${'..%2f'.repeat(k)}secret.txt`);
      targets.push(`/s/alpha%2f${'..%2f'.repeat(k)}secret.txt/x`);
    }
    for (const { file } of secrets) {
      targets.push(`/s/alpha/${encodeURIComponent(file)}`);
      targets.push(`/s/alpha/${file}`);
      targets.push(`/s/alpha/%2f${file.slice(1)}`);
      targets.push(`/s/alpha//${file.slice(1)}`);
    }

    for (const target of targets) {
      const res = await rawGet(target);
      const leaked = secrets.filter((s) => res.text.includes(s.content));
      assert.deepStrictEqual(leaked.map((s) => s.file), [], `GET ${target} answered ${res.status} with a file from outside the deploy`);
    }
    const home = await rawGet('/s/alpha/index.html');
    assert.strictEqual(home.status, 200, 'the site still serves');
    assert.ok(home.text.endsWith('alpha home'));
    assert.strictEqual((await rawGet('/health')).status, 200);
  });
});
