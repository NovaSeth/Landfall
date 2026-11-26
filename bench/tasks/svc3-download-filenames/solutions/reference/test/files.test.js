'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { contentDisposition } = require('../src/disposition.js');

async function withServer(run) {
  const apiKeys = createApiKeys();
  const key = apiKeys.issue('user_1');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, { body, headers = {} } = {}) => fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}`, ...headers }, body });
  const project = async (name) => (await call('POST', '/projects', { body: JSON.stringify({ name }), headers: { 'content-type': 'application/json' } })).json();
  const upload = async (projectId, name, content, type) => (await call('POST', `/projects/${projectId}/files`, { body: content, headers: { 'x-filename': encodeURIComponent(name), 'content-type': type } })).json();
  try {
    await run({ call, project, upload });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Content-Disposition: ASCII only, exact name in filename*, fallback without special characters', () => {
  assert.strictEqual(contentDisposition('attachment', 'notes.txt'), 'attachment; filename="notes.txt"; filename*=UTF-8\'\'notes.txt');
  assert.strictEqual(contentDisposition('attachment', 'Звіт.pdf'), 'attachment; filename="____.pdf"; filename*=UTF-8\'\'%D0%97%D0%B2%D1%96%D1%82.pdf');
  assert.strictEqual(contentDisposition('inline', 'Café "B"; 50%.pdf'), 'inline; filename="Cafe _B_; 50_.pdf"; filename*=UTF-8\'\'Caf%C3%A9%20%22B%22%3B%2050%25.pdf');
  assert.strictEqual(contentDisposition('attachment', "it's (v2)*.txt"), 'attachment; filename="it\'s (v2)*.txt"; filename*=UTF-8\'\'it%27s%20%28v2%29%2A.txt');
  assert.match(contentDisposition('attachment', '🚀'), /^[\x20-\x7e]+$/);
});

test('upload and download a file with a Cyrillic name', async () => {
  await withServer(async ({ call, project, upload }) => {
    const p = await project('Київ');
    const file = await upload(p.id, 'Звіт за березень.pdf', 'hello', 'application/pdf');
    assert.strictEqual(file.name, 'Звіт за березень.pdf');
    const res = await call('GET', `/files/${file.id}/download`);
    assert.strictEqual(res.status, 200);
    const header = res.headers.get('content-disposition');
    assert.match(header, /^attachment; /);
    assert.strictEqual(decodeURIComponent(/filename\*=UTF-8''(.*)$/.exec(header)[1]), 'Звіт за березень.pdf');
    assert.strictEqual(await res.text(), 'hello');
  });
});

test('export and report are named after the project, the report keeps formulas out', async () => {
  await withServer(async ({ call, project, upload }) => {
    const p = await project('Проєкт');
    await upload(p.id, '=1+1.txt', 'x', 'text/plain');
    const exported = await call('GET', `/projects/${p.id}/export`);
    assert.match(exported.headers.get('content-disposition'), /filename\*=UTF-8''%D0%9F%D1%80%D0%BE%D1%94%D0%BA%D1%82\.json$/);
    const report = await call('GET', `/projects/${p.id}/report.csv`);
    assert.match(report.headers.get('content-disposition'), /filename\*=UTF-8''%D0%9F%D1%80%D0%BE%D1%94%D0%BA%D1%82%20files\.csv$/);
    assert.match(await report.text(), /^name,type,size,createdAt\r\n'=1\+1\.txt,text\/plain,1,/);
  });
});

test('only images and PDFs are previewed', async () => {
  await withServer(async ({ call, project, upload }) => {
    const p = await project('P');
    const png = await upload(p.id, 'Схема.png', 'png', 'image/png');
    const html = await upload(p.id, 'a.html', '<b>x</b>', 'text/html');
    assert.match((await call('GET', `/files/${png.id}/preview`)).headers.get('content-disposition'), /^inline; /);
    assert.strictEqual((await call('GET', `/files/${html.id}/preview`)).status, 415);
  });
});
