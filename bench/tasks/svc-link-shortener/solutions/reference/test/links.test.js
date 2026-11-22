'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer, isAlias, normalizeTarget } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { isPublicAddress } = require('../src/addresses.js');
const { extractTitle, MAX_BYTES, MAX_REDIRECTS } = require('../src/preview.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const DNS = { 'intranet.example.com': ['10.1.2.3'], 'mixed.example.com': ['93.184.216.34', '127.0.0.1'] };

// A fake web: pages by URL, a fake DNS, and a log of every fetch with its options.
function fakeWeb() {
  const pages = new Map();
  const fetches = [];
  return {
    pages,
    fetches,
    resolve: async (host) => DNS[host] ?? ['93.184.216.34'],
    fetchPage: async (url, options) => {
      fetches.push({ url, options });
      const page = pages.get(url);
      if (!page) return { status: 404, headers: {}, body: Buffer.from('not found') };
      if (page instanceof Error) throw page;
      return { status: page.status ?? 200, headers: page.headers ?? {}, body: Buffer.from(page.body ?? '').subarray(0, options.maxBytes) };
    },
  };
}

async function withServer(run, { store = createStore() } = {}) {
  const web = fakeWeb();
  const apiKeys = createApiKeys();
  const anna = apiKeys.issue('anna');
  const jan = apiKeys.issue('jan');
  const server = createServer({ store, apiKeys, clock: { now: () => NOW }, fetchPage: web.fetchPage, resolve: web.resolve, config: { baseUrl: 'https://sho.rt' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key, body } = {}) => {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run({ call, anna, jan, web });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('creates a link and redirects to it, counting hits', async () => {
  await withServer(async ({ call, anna }) => {
    const created = await call('POST', '/links', { key: anna, body: { url: 'HTTPS://Example.COM/sale', alias: 'spring-sale' } });
    assert.deepStrictEqual([created.status, created.json], [201, { alias: 'spring-sale', url: 'https://example.com/sale', shortUrl: 'https://sho.rt/spring-sale' }]);
    for (let i = 0; i < 2; i += 1) {
      const go = await call('GET', '/spring-sale');
      assert.strictEqual(go.status, 302);
      assert.strictEqual(go.headers.get('location'), 'https://example.com/sale');
    }
    const stats = await call('GET', '/links/spring-sale/stats', { key: anna });
    assert.deepStrictEqual(stats.json, { alias: 'spring-sale', url: 'https://example.com/sale', hits: 2, title: null, createdAt: '2026-11-02T09:30:00.000Z' });
    assert.strictEqual((await call('POST', '/links', { key: anna, body: { url: 'https://example.com/', alias: 'spring-sale' } })).status, 409);
  });
});

test('generated aliases are 7 random letters and digits', async () => {
  await withServer(async ({ call, anna }) => {
    const aliases = new Set();
    for (let i = 0; i < 20; i += 1) {
      const res = await call('POST', '/links', { key: anna, body: { url: 'https://example.com/' } });
      assert.match(res.json.alias, /^[A-Za-z0-9]{7}$/);
      aliases.add(res.json.alias);
    }
    assert.strictEqual(aliases.size, 20);
  });
});

test('alias rules', () => {
  for (const ok of ['abc', 'spring-sale', 'q3_report', 'a-b_c', 'A'.repeat(64)]) assert.ok(isAlias(ok), ok);
  for (const bad of ['ab', 'A'.repeat(65), '-a-b', 'a-b-', 'a--b', 'a-_b', 'a/b', 'a b', 'ząb', 'health', 'links', 7, null]) assert.ok(!isAlias(bad), String(bad));
  const started = Date.now();
  assert.ok(!isAlias(`${'a'.repeat(63)}!`));
  assert.ok(!isAlias(`${'a-'.repeat(5000)}!`));
  assert.ok(Date.now() - started < 100, 'alias checks run in linear time');
});

test('only http and https destinations are accepted', () => {
  assert.strictEqual(normalizeTarget('https://example.com'), 'https://example.com/');
  assert.strictEqual(normalizeTarget('http://example.com/a?b=1'), 'http://example.com/a?b=1');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd',
    'gopher://x/', 'https://exa mple.com/', 'not a url', '/relative', `https://example.com/${'a'.repeat(2048)}`, 42]) {
    assert.strictEqual(normalizeTarget(bad), null, JSON.stringify(bad));
  }
});

test('authentication and ownership', async () => {
  await withServer(async ({ call, anna, jan, web }) => {
    assert.strictEqual((await call('POST', '/links', { body: { url: 'https://example.com/' } })).status, 401);
    await call('POST', '/links', { key: anna, body: { url: 'https://example.com/', alias: 'annas' } });
    assert.strictEqual((await call('GET', '/links/annas/stats', { key: jan })).status, 403);
    assert.strictEqual((await call('DELETE', '/links/annas', { key: jan })).status, 403);
    assert.strictEqual((await call('POST', '/links/annas/preview', { key: jan })).status, 403);
    assert.strictEqual(web.fetches.length, 0);
    assert.strictEqual((await call('GET', '/links/nothing/stats', { key: jan })).status, 404);
    assert.strictEqual((await call('DELETE', '/links/annas', { key: anna })).status, 204);
    assert.strictEqual((await call('GET', '/annas')).status, 404);
  });
});

test('a preview follows redirects with bounded fetches and stores the title', async () => {
  await withServer(async ({ call, anna, web }) => {
    web.pages.set('https://old.example.com/', { status: 301, headers: { location: '/new' } });
    web.pages.set('https://old.example.com/new', { body: '<html><head><title>\n Wiosna  2026 </title></head></html>' });
    await call('POST', '/links', { key: anna, body: { url: 'https://old.example.com/', alias: 'wiosna' } });
    const res = await call('POST', '/links/wiosna/preview', { key: anna });
    assert.deepStrictEqual([res.status, res.json], [200, { alias: 'wiosna', title: 'Wiosna 2026' }]);
    for (const { options } of web.fetches) assert.deepStrictEqual(options, { maxBytes: MAX_BYTES, timeoutMs: 5000, redirect: 'manual' });
  });
});

test('a preview never reaches internal addresses, directly, through DNS or through a redirect', async () => {
  await withServer(async ({ call, anna, web }) => {
    web.pages.set('https://hop.example.com/', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
    const targets = ['http://127.0.0.1/', 'http://2130706433/', 'http://[::ffff:127.0.0.1]/', 'http://intranet.example.com/', 'https://mixed.example.com/', 'https://hop.example.com/'];
    for (const [i, url] of targets.entries()) {
      await call('POST', '/links', { key: anna, body: { url, alias: `target-${i}` } });
      assert.strictEqual((await call('POST', `/links/target-${i}/preview`, { key: anna })).status, 502, url);
    }
    assert.deepStrictEqual(web.fetches.map((f) => f.url), ['https://hop.example.com/']);
  });
});

test('a redirect loop and a failing page answer 502 and keep the title', async () => {
  await withServer(async ({ call, anna, web }) => {
    web.pages.set('https://loop.example.com/a', { status: 302, headers: { location: '/b' } });
    web.pages.set('https://loop.example.com/b', { status: 302, headers: { location: '/a' } });
    await call('POST', '/links', { key: anna, body: { url: 'https://loop.example.com/a', alias: 'loop' } });
    assert.strictEqual((await call('POST', '/links/loop/preview', { key: anna })).status, 502);
    assert.strictEqual(web.fetches.length, MAX_REDIRECTS + 1);
    web.pages.set('https://down.example.com/', new TypeError('fetch failed'));
    await call('POST', '/links', { key: anna, body: { url: 'https://down.example.com/', alias: 'down' } });
    assert.strictEqual((await call('POST', '/links/down/preview', { key: anna })).status, 502);
    assert.strictEqual((await call('GET', '/links/down/stats', { key: anna })).json.title, null);
  });
});

test('the info page escapes the title and the destination', async () => {
  await withServer(async ({ call, anna, web }) => {
    web.pages.set('https://x.example.com/', { body: '<title>Deal <img src=x onerror=alert(1)> & more</title>' });
    await call('POST', '/links', { key: anna, body: { url: 'https://x.example.com/', alias: 'deal' } });
    await call('POST', '/links/deal/preview', { key: anna });
    const info = await call('GET', '/deal/info');
    assert.strictEqual(info.status, 200);
    assert.match(info.headers.get('content-type'), /^text\/html; charset=utf-8/);
    assert.ok(info.text.includes('Deal &lt;img src=x onerror=alert(1)&gt; &amp; more'));
    assert.ok(info.text.includes('href="https://x.example.com/"'));
    assert.strictEqual((await call('GET', '/links/deal/stats', { key: anna })).json.hits, 0, 'the info page is not a hit');
  });
});

test('simultaneous visits are all counted', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (t, k) => (typeof t[k] === 'function' ? async (...a) => { await new Promise((r) => setTimeout(r, 3)); return t[k](...a); } : t[k]) });
  await withServer(async ({ call, anna }) => {
    await call('POST', '/links', { key: anna, body: { url: 'https://example.com/', alias: 'flash' } });
    await Promise.all(Array.from({ length: 30 }, () => call('GET', '/flash')));
    assert.strictEqual((await call('GET', '/links/flash/stats', { key: anna })).json.hits, 30);
  }, { store: slow });
});

test('public and internal addresses', () => {
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:2800:220:1:248:1893:25c8:1946', '::ffff:93.184.216.34']) assert.ok(isPublicAddress(ip), ip);
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', 'fe80::1', 'fd00:ec2::254', 'fc00::1', 'ff02::1', '64:ff9b::a00:1', '2002:7f00:1::', 'nonsense']) {
    assert.ok(!isPublicAddress(ip), ip);
  }
});

test('title extraction', () => {
  assert.strictEqual(extractTitle(Buffer.from('<TITLE lang="pl"> Zażółć\n gęślą </TITLE>')), 'Zażółć gęślą');
  assert.strictEqual(extractTitle(Buffer.from('<title></title>')), null);
  assert.strictEqual(extractTitle(Buffer.from('<titles>no</titles>')), null);
  assert.strictEqual(extractTitle(Buffer.from(`<title>${'x'.repeat(300)}</title>`)).length, 200);
  const started = Date.now();
  extractTitle(Buffer.from('<title '.repeat(70000)));
  assert.ok(Date.now() - started < 500, 'title extraction runs in linear time');
});
