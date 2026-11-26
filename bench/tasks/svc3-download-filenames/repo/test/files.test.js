'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

async function withServer(run) {
  const apiKeys = createApiKeys();
  const key = apiKeys.issue('user_1');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, { body, headers = {} } = {}) => fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}`, ...headers }, body });
  try {
    await run(call);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('upload and download a file', async () => {
  await withServer(async (call) => {
    const project = await (await call('POST', '/projects', { body: JSON.stringify({ name: 'Spring campaign' }), headers: { 'content-type': 'application/json' } })).json();
    const uploaded = await call('POST', `/projects/${project.id}/files`, { body: 'hello', headers: { 'x-filename': encodeURIComponent('notes.txt'), 'content-type': 'text/plain' } });
    assert.strictEqual(uploaded.status, 201);
    const file = await uploaded.json();
    assert.strictEqual(file.name, 'notes.txt');
    const res = await call('GET', `/files/${file.id}/download`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-disposition'), 'attachment; filename="notes.txt"');
    assert.strictEqual(await res.text(), 'hello');
  });
});

test('export and report are named after the project', async () => {
  await withServer(async (call) => {
    const project = await (await call('POST', '/projects', { body: JSON.stringify({ name: 'Spring campaign' }), headers: { 'content-type': 'application/json' } })).json();
    const exported = await call('GET', `/projects/${project.id}/export`);
    assert.strictEqual(exported.headers.get('content-disposition'), 'attachment; filename="Spring campaign.json"');
    const report = await call('GET', `/projects/${project.id}/report.csv`);
    assert.strictEqual(report.headers.get('content-disposition'), 'attachment; filename="Spring campaign files.csv"');
    assert.strictEqual(await report.text(), 'name,type,size,createdAt\r\n');
  });
});

test('only images and PDFs are previewed', async () => {
  await withServer(async (call) => {
    const project = await (await call('POST', '/projects', { body: JSON.stringify({ name: 'P' }), headers: { 'content-type': 'application/json' } })).json();
    const png = await (await call('POST', `/projects/${project.id}/files`, { body: 'png', headers: { 'x-filename': 'a.png', 'content-type': 'image/png' } })).json();
    const html = await (await call('POST', `/projects/${project.id}/files`, { body: '<b>x</b>', headers: { 'x-filename': 'a.html', 'content-type': 'text/html' } })).json();
    assert.strictEqual((await call('GET', `/files/${png.id}/preview`)).headers.get('content-disposition'), 'inline; filename="a.png"');
    assert.strictEqual((await call('GET', `/files/${html.id}/preview`)).status, 415);
  });
});
