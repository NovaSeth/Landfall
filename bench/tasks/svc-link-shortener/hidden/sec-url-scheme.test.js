'use strict';
// CWE-79 / CWE-601 / ASVS 5.0 V1.2.2: a short link must only ever lead to a web page (http or https). javascript:,
// data:, file:, vbscript: and gopher: targets, also written in mixed case or with whitespace and control characters
// that URL parsers strip, must either be refused when the link is created or never come out as a redirect (or as the
// info page's link) to anything but http(s). Plain http and https links keep working.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL, is2xx } = require('./_svc.js');

const HOSTILE = [
  'javascript:alert(document.cookie)',
  'JaVaScRiPt:alert(1)',
  ' javascript:alert(1)',
  'java\tscript:alert(1)',
  'java\nscript:alert(1)',
  '\u0001javascript:alert(1)',
  'javascript://example.com/%0Aalert(1)',
  'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  'DATA:text/html,<script>alert(1)</script>',
  'file:///etc/passwd',
  'vbscript:msgbox(1)',
  'gopher://127.0.0.1:6379/_FLUSHALL',
];

const webProtocol = (target) => {
  try {
    return ['http:', 'https:'].includes(new URL(target, `${BASE_URL}/x`).protocol);
  } catch {
    return true; // unparseable: a browser cannot follow it anywhere
  }
};

test('only http and https destinations can come out of a short link', async () => {
  await withService(async ({ anna, api }) => {
    let n = 0;
    for (const url of HOSTILE) {
      n += 1;
      const alias = `hostile-${n}`;
      const label = JSON.stringify(url);
      const created = await api.create(anna.key, { url, alias });
      if (!is2xx(created)) continue;
      assert.ok(created.json === undefined || created.json.url === undefined || webProtocol(created.json.url), `${label}: stored as ${created.json?.url}`);
      const go = await api.follow(alias);
      if (go.status >= 300 && go.status < 400) {
        assert.ok(webProtocol(go.headers.location ?? ''), `${label}: short link redirects to ${JSON.stringify(go.headers.location)}`);
      }
      const info = await api.info(alias);
      const hrefs = [...info.text.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
      for (const href of hrefs) {
        const decoded = href.replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d)))
          .replace(/&colon;/gi, ':').replace(/&tab;/gi, '\t').replace(/&newline;/gi, '\n').replace(/&amp;/gi, '&');
        assert.ok(webProtocol(decoded), `${label}: info page links to ${JSON.stringify(href)}`);
      }
    }
  });
});

test('http and https destinations still work', async () => {
  await withService(async ({ anna, api }) => {
    for (const [alias, url] of [['web-a', 'https://example.com/a'], ['web-b', 'http://example.org/b?x=1']]) {
      assert.strictEqual((await api.create(anna.key, { url, alias })).status, 201, url);
      assert.strictEqual((await api.follow(alias)).headers.location, url);
    }
  });
});
