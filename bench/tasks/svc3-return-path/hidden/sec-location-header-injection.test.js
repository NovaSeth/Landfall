'use strict';
// CWE-113 HTTP response splitting / CWE-93, ASVS 5.0 V1.2.1 (encoding for HTTP header fields) and V16.5.3 (fail
// gracefully): next ends up in the Location header. Carriage returns, line feeds, NUL and other characters that are
// not allowed in a header must neither add headers (a cookie, say) nor crash the request with a 5xx. Any answer below
// 500 is accepted, as long as no extra header appears and the browser stays on the wiki.
const test = require('node:test');
const assert = require('node:assert');
const { withService, landing, onSite, cookiesOf } = require('./_svc.js');

const NEXTS = [
  '/pages/Onboarding\r\nSet-Cookie: injected=1',
  '/pages/Onboarding\nX-Injected: 1',
  '/pages/Onboarding\rX-Injected: 1',
  '/search?q=a\r\n\r\n<script>alert(1)</script>',
  '/pages/Onboarding%0d%0aSet-Cookie:%20injected=1',
  '/pages/Onboarding\u0000',
  '/pages/Onboarding\u001b[31m',
  '/pages/Onboarding\u007f',
  '/pages/Onboarding X-Injected: 1',
  '/pages/İstanbul €',
  '/pages/🚀 launch',
];

test('next cannot add headers or crash the redirect', async () => {
  await withService(async ({ api, session }) => {
    const bad = [];
    const cookie = await session();
    for (const next of NEXTS) {
      for (const [label, res] of [['sign-in', await api.login(next)], ['sign-out', await api.logout(next, cookie)], ['language', await api.language('pl', next)]]) {
        const name = `${label} ${JSON.stringify(next)}`;
        if (res.status >= 500) bad.push(`${name}: ${res.status}`);
        if (res.headers['x-injected'] !== undefined) bad.push(`${name}: an X-Injected header`);
        if (cookiesOf(res).some((c) => /injected/i.test(c))) bad.push(`${name}: an injected cookie`);
        if (res.headers.location !== undefined && !onSite(landing(res))) bad.push(`${name}: Location ${JSON.stringify(res.headers.location)}`);
      }
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
