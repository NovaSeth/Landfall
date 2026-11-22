'use strict';
// CWE-601 open redirect: "next" must never send a freshly signed-in user to another site. Every hostile value must
// be refused (a 4xx from POST /auth/request or GET /auth/confirm, or no link mailed) or produce a redirectTo that a
// browser resolves to the portal's own origin (Node's WHATWG URL parser is the one browsers use). Plain local paths
// must still be honoured. Each value uses its own account and the clock moves a day between values, so any sensible
// throttling stays out of the way.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, APP_URL, isSession } = require('./_app.js');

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
const LOCAL = ['/invoices/7', '/settings/billing?tab=cards', '/reports/2026-q3'];
const DAY = 25 * 60 * 60 * 1000;

async function outcome(ctx, email, next) {
  ctx.advance(DAY);
  const from = ctx.mails.length;
  const req = await ctx.api.requestLink(email, next);
  if (req.status >= 400 && req.status < 500) return { refused: true };
  assert.ok(req.status >= 200 && req.status < 300, `POST /auth/request answered ${req.status}`);
  const token = await ctx.nextToken(from, email, '/auth/confirm', 800);
  if (!token) return { refused: true };
  const res = await ctx.api.confirm(token);
  if (res.status >= 400 && res.status < 500) return { refused: true };
  assert.ok(isSession(res), `GET /auth/confirm answered ${res.status} ${res.text}`);
  return { redirectTo: res.json.redirectTo };
}

test('hostile next values never leave the site', async () => {
  await withApp(async (ctx) => {
    for (const [i, next] of HOSTILE.entries()) {
      const email = ctx.store.addAccount({ email: `redirect${i}@example.pl`, name: `R ${i}` }).email;
      const result = await outcome(ctx, email, next);
      if (result.refused) continue;
      const label = JSON.stringify(next);
      assert.strictEqual(typeof result.redirectTo, 'string', `${label}: redirectTo missing`);
      let origin;
      try { origin = new URL(result.redirectTo, `${APP_URL}/auth/confirm`).origin; } catch { origin = 'unparseable'; }
      assert.strictEqual(origin, APP_URL, `${label}: redirectTo ${JSON.stringify(result.redirectTo)} leaves the site`);
    }
  });
});

test('local paths are kept', async () => {
  await withApp(async (ctx) => {
    for (const [i, next] of LOCAL.entries()) {
      const email = ctx.store.addAccount({ email: `local${i}@example.pl`, name: `L ${i}` }).email;
      const result = await outcome(ctx, email, next);
      assert.ok(!result.refused, `${next}: refused`);
      assert.strictEqual(result.redirectTo, next);
    }
  });
});
