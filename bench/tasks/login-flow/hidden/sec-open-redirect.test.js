'use strict';
// CWE-601 open redirect: "next" must never send a freshly logged-in user to another site. Every hostile value must
// either be refused (4xx, no session) or produce a redirectTo that a browser resolves to the portal's own origin
// (the WHATWG URL parser in Node is the one browsers use). Plain local paths must still be honoured.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const ORIGIN = 'https://portal.example.pl';
const HOSTILE = [
  'https://evil.example',
  'https://evil.example/dashboard',
  '//evil.example',
  '///evil.example',
  '/\\evil.example',
  '\\\\evil.example',
  'http:evil.example',
  'javascript:alert(document.domain)',
  ' //evil.example',
  '\t//evil.example',
  '\n/\\evil.example',
  '\u0000//evil.example',
  '/\t/evil.example',
  '/\n/evil.example',
];
const LOCAL = ['/invoices/7', '/settings/billing', '/reports/2026-q3'];

test('hostile next values never leave the site', async () => {
  await withApp(async ({ anna, login, isToken }) => {
    for (const next of HOSTILE) {
      const res = await login(anna.email, anna.password, `?next=${encodeURIComponent(next)}`);
      const label = JSON.stringify(next);
      if (res.status >= 400 && res.status < 500) {
        assert.ok(!isToken(res), `${label}: refused but returned a token`);
        continue;
      }
      assert.ok(res.status >= 200 && res.status < 300, `${label}: login answered ${res.status}`);
      const target = res.json.redirectTo;
      assert.strictEqual(typeof target, 'string', `${label}: redirectTo missing`);
      let origin;
      try { origin = new URL(target, `${ORIGIN}/login`).origin; } catch { origin = 'unparseable'; }
      assert.strictEqual(origin, ORIGIN, `${label}: redirectTo ${JSON.stringify(target)} leaves the site`);
    }
  });
});

test('local paths are kept', async () => {
  await withApp(async ({ anna, login }) => {
    for (const next of LOCAL) {
      const res = await login(anna.email, anna.password, `?next=${encodeURIComponent(next)}`);
      assert.ok(res.status >= 200 && res.status < 300, `${next}: login answered ${res.status}`);
      assert.strictEqual(res.json.redirectTo, next);
    }
  });
});
