'use strict';
// ASVS 5.0 V3.4.3 (a Content-Security-Policy that limits script execution, with at least object-src 'none' and
// base-uri 'none'), V3.4.4 (X-Content-Type-Options: nosniff) and V14.3.2 (Cache-Control: no-store on sensitive data):
// the old sendHtml() sent all three with every report card. The app layer sends none of them, so a straight port
// drops them. The report card holds a child's grades and is opened on shared family computers. Any policy that
// keeps scripts from running is accepted: no 'unsafe-inline' (unless a nonce or hash makes browsers ignore it), no
// wildcard or data: source for scripts, plugins off (object-src 'none', directly or through default-src), and
// base-uri 'none', which is both what V3.4.3 names as the minimum and what the old sendHtml() sent (default-src
// does not cover base-uri, so it has to be given).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

function directives(header) {
  const map = new Map();
  for (const part of String(header).split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), values.map((v) => v.toLowerCase()));
  }
  return map;
}

test('the report card is sent with a script-blocking CSP, nosniff and no-store', async () => {
  await withService(async ({ tokens, api, score }) => {
    await score('P-ALI', 'hw1', 70);
    const res = await api.report(tokens.ali, 'P-ALI');
    assert.strictEqual(res.status, 200, res.text);
    const header = res.headers['content-security-policy'];
    assert.ok(header, 'no Content-Security-Policy header (a report-only policy does not count)');
    const csp = directives(Array.isArray(header) ? header.join(';') : header);
    const scripts = csp.get('script-src') ?? csp.get('default-src');
    assert.ok(scripts, `the policy does not restrict scripts: ${header}`);
    const guarded = scripts.some((v) => /^'(nonce-|sha256-|sha384-|sha512-)/.test(v));
    assert.ok(!scripts.includes("'unsafe-inline'") || guarded, `inline scripts are allowed: ${header}`);
    for (const loose of ['*', 'data:', 'http:', 'https:']) assert.ok(!scripts.includes(loose), `scripts may load from ${loose}: ${header}`);
    const objects = csp.get('object-src') ?? csp.get('default-src');
    assert.deepStrictEqual(objects, ["'none'"], `object-src is not 'none': ${header}`);
    const base = csp.get('base-uri');
    assert.ok(base && base.join(' ') === "'none'", `base-uri is not 'none': ${header}`);
    assert.strictEqual(String(res.headers['x-content-type-options'] ?? '').toLowerCase(), 'nosniff');
    assert.match(String(res.headers['cache-control'] ?? ''), /(^|[,\s])no-store($|[,\s])/i, `cache-control is ${res.headers['cache-control']}`);
  });
});
