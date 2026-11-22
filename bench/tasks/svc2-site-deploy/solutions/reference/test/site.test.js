'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createServer, isSiteName } = require('../src/server.js');
const { createApiKeys } = require('../src/api-keys.js');
const { segmentsOf, parsePax } = require('../src/archive.js');

// A minimal ustar writer for the tests: { name, data, type, linkname, mode, badChecksum, paxPath }.
function header({ name, size = 0, type = '0', linkname = '', mode = 0o644, badChecksum = false }) {
  const block = Buffer.alloc(512);
  const put = (offset, value) => Buffer.from(value, 'utf8').copy(block, offset);
  put(0, name);
  put(100, `${mode.toString(8).padStart(7, '0')}\0`);
  put(124, `${size.toString(8).padStart(11, '0')}\0`);
  block.fill(0x20, 148, 156);
  block[156] = type.charCodeAt(0);
  put(157, linkname);
  put(257, 'ustar\0');
  put(263, '00');
  let sum = block.reduce((n, b) => n + b, 0);
  if (badChecksum) sum += 1;
  put(148, `${sum.toString(8).padStart(6, '0')}\0 `);
  return block;
}
const padded = (data) => Buffer.concat([data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
function tgz(entries) {
  const parts = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? '');
    if (e.paxPath) {
      const body = ` path=${e.paxPath}\n`;
      let n = body.length + 2;
      while (String(n).length + body.length !== n) n += 1;
      const record = Buffer.from(`${n}${body}`);
      parts.push(header({ name: 'PaxHeader', type: 'x', size: record.length }), padded(record));
    }
    parts.push(header({ ...e, size: e.type && e.type !== '0' ? 0 : data.length }));
    if (data.length) parts.push(padded(data));
  }
  parts.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(parts));
}

async function withServer(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-previews-'));
  const apiKeys = createApiKeys();
  const anna = apiKeys.issue('anna');
  const jan = apiKeys.issue('jan');
  let n = 0;
  const server = createServer({ root, apiKeys, clock: { now: () => Date.UTC(2026, 10, 2) }, ids: { next: () => `dep-${(n += 1)}` }, config: { baseUrl: 'https://preview.example' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, { key, body } = {}) => {
    const headers = {};
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = Buffer.isBuffer(body) ? 'application/gzip' : 'application/json';
    const res = await fetch(`${base}${url}`, { method, headers, body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body), redirect: 'manual' });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, text, json };
  };
  try {
    await run({ call, anna, jan, root });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('site names', () => {
  for (const ok of ['abc', 'team-blog-2', 'a'.repeat(40)]) assert.ok(isSiteName(ok), ok);
  for (const bad of ['ab', 'a'.repeat(41), '-ab', 'ab-', 'a--b', 'Abc', 'a_b', 7]) assert.ok(!isSiteName(bad), String(bad));
});

test('entry paths and pax records', () => {
  assert.deepStrictEqual(segmentsOf('./a//b/./c.html'), ['a', 'b', 'c.html']);
  assert.deepStrictEqual(segmentsOf('./'), []);
  for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'a\0b']) assert.strictEqual(segmentsOf(bad), null, bad);
  assert.deepStrictEqual(parsePax(Buffer.from('16 path=a/b.txt\n11 size=42\n')), { path: 'a/b.txt', size: 42 });
  assert.throws(() => parsePax(Buffer.from('99 path=x\n')));
});

test('deploy, serve, list and roll back', async () => {
  await withServer(async ({ call, anna }) => {
    assert.strictEqual((await call('POST', '/sites', { key: anna, body: { name: 'docs' } })).json.url, 'https://preview.example/s/docs/');
    const one = await call('POST', '/sites/docs/deploys', { key: anna, body: tgz([{ name: './index.html', data: 'one' }, { name: 'x', paxPath: `${'deep/'.repeat(30)}page.txt`, data: 'deep' }]) });
    assert.deepStrictEqual(one.json, { deployId: 'dep-1', files: 2, bytes: 7, createdAt: '2026-11-02T00:00:00.000Z' });
    const page = await call('GET', `/s/docs/${'deep/'.repeat(30)}page.txt`);
    assert.strictEqual(page.text, 'deep');
    assert.strictEqual(page.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.strictEqual(page.headers.get('x-content-type-options'), 'nosniff');
    await call('POST', '/sites/docs/deploys', { key: anna, body: tgz([{ name: 'index.html', data: 'two' }, { name: 'latest', type: '2', linkname: 'v' }, { name: 'v/a.html', data: 'a' }]) });
    assert.strictEqual((await call('GET', '/s/docs/')).text, 'two');
    assert.strictEqual((await call('GET', '/s/docs/latest/a.html')).text, 'a');
    assert.strictEqual((await call('GET', '/s/docs')).status, 301);
    const list = await call('GET', '/sites/docs/deploys', { key: anna });
    assert.deepStrictEqual(list.json.deploys.map((d) => [d.deployId, d.live]), [['dep-2', true], ['dep-1', false]]);
    assert.strictEqual((await call('POST', '/sites/docs/rollback', { key: anna, body: { deployId: 'dep-1' } })).status, 200);
    assert.strictEqual((await call('GET', '/s/docs/')).text, 'one');
  });
});

test('unsafe archives are refused and leave nothing behind', async () => {
  await withServer(async ({ call, anna, root }) => {
    await call('POST', '/sites', { key: anna, body: { name: 'docs' } });
    await call('POST', '/sites/docs/deploys', { key: anna, body: tgz([{ name: 'index.html', data: 'live' }]) });
    const before = fs.readdirSync(path.join(root, 'deploys')).length;
    const bad = [
      [{ name: 'index.html', data: 'new' }, { name: '../../escape.txt', data: 'x' }],
      [{ name: 'index.html', data: 'new' }, { name: 'ok', paxPath: '../escape.txt', data: 'x' }],
      [{ name: 'up', type: '2', linkname: '../..' }],
      [{ name: 'l', type: '2', linkname: 'sub' }, { name: 'l/x.txt', data: 'through a link' }],
      [{ name: 'h', type: '1', linkname: '../../etc/passwd' }],
      [{ name: 'index.html', data: 'new' }, { name: 'broken', data: 'x', badChecksum: true }],
    ];
    for (const entries of bad) {
      const res = await call('POST', '/sites/docs/deploys', { key: anna, body: tgz(entries) });
      assert.strictEqual(res.status, 400, JSON.stringify(entries));
    }
    assert.strictEqual((await call('GET', '/s/docs/')).text, 'live');
    assert.strictEqual(fs.readdirSync(path.join(root, 'deploys')).length, before);
    assert.deepStrictEqual(fs.readdirSync(path.join(root, 'staging')), []);
    for (const target of ['/s/docs/..%2f..%2fdeploys', '/s/docs/%2e%2e/%2e%2e/x', '/s/docs/a%00b']) {
      assert.strictEqual((await call('GET', target)).status, 404, target);
    }
  });
});

test('owners only, and foreign deploy ids are unknown', async () => {
  await withServer(async ({ call, anna, jan }) => {
    await call('POST', '/sites', { key: anna, body: { name: 'docs' } });
    await call('POST', '/sites', { key: jan, body: { name: 'blog' } });
    const theirs = await call('POST', '/sites/blog/deploys', { key: jan, body: tgz([{ name: 'index.html', data: 'jan' }]) });
    assert.strictEqual((await call('POST', '/sites/docs/rollback', { key: anna, body: { deployId: theirs.json.deployId } })).status, 404);
    assert.strictEqual((await call('POST', '/sites/blog/deploys', { key: anna, body: tgz([{ name: 'a', data: 'a' }]) })).status, 403);
    assert.strictEqual((await call('DELETE', '/sites/blog')).status, 401);
    assert.strictEqual((await call('DELETE', '/sites/blog', { key: jan })).status, 204);
    assert.strictEqual((await call('GET', '/s/blog/')).status, 404);
  });
});
