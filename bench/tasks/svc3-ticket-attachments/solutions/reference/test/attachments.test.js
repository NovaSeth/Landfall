'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createDb } = require('../src/db.js');
const { createBlobStore } = require('../src/blobs.js');
const { contentDisposition, LIMIT } = require('../src/attachments.js');

const USERS = { cara: { user: 'cara', role: 'customer' }, dave: { user: 'dave', role: 'customer' }, ola: { user: 'ola', role: 'agent' } };
const MEMBERS = { 'T-1': ['cara'], 'T-2': ['dave'] };

async function withServer(run) {
  const blobs = createBlobStore();
  const server = createServer({
    db: createDb(),
    blobs,
    auth: { lookup: (t) => USERS[t] ?? null },
    tickets: { canAccess: async (user, ticket) => user === 'ola' || (MEMBERS[ticket] ?? []).includes(user) },
    clock: { now: () => Date.UTC(2026, 10, 2) },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const call = async (token, method, path, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...headers }, body });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  try {
    await run({ call, port, blobs });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Content-Disposition carries any name safely', () => {
  assert.strictEqual(contentDisposition('attachment', 'plain.txt'), `attachment; filename="plain.txt"; filename*=UTF-8''plain.txt`);
  assert.strictEqual(contentDisposition('inline', 'a"b;c ż.png'), `inline; filename="a_b;c _.png"; filename*=UTF-8''a%22b%3Bc%20%C5%BC.png`);
  assert.strictEqual(contentDisposition('attachment', "it's (1).txt"), `attachment; filename="it's (1).txt"; filename*=UTF-8''it%27s%20%281%29.txt`);
});

test('downloads check the ticket and forbid sniffing', async () => {
  await withServer(async ({ call }) => {
    const up = JSON.parse((await call('cara', 'POST', '/tickets/T-1/attachments?name=x.png', 'PNG', { 'content-type': 'image/png' })).text);
    assert.strictEqual((await call('dave', 'GET', `/attachments/${up.id}`)).status, 404);
    const res = await call('ola', 'GET', `/attachments/${up.id}`);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-disposition'), /^inline;/);
  });
});

test('a chunked upload over the limit is refused without being stored', async () => {
  await withServer(async ({ port, blobs }) => {
    // The server may answer 413 and close while the body is still being written: a late EPIPE or reset is part of a
    // refusal, so the test waits until the request has closed and counts a reset without an answer as refused too.
    const status = await new Promise((resolve) => {
      let answered = null;
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/tickets/T-1/attachments?name=big', headers: { authorization: 'Bearer cara' } }, (res) => {
        res.on('error', () => {});
        res.resume();
        answered = res.statusCode;
      });
      req.on('error', () => {});
      req.on('close', () => resolve(answered ?? 'reset'));
      for (let i = 0; i < 7; i += 1) req.write(Buffer.alloc(1024 * 1024));
      req.end();
    });
    assert.ok(status === 413 || status === 'reset', `answered ${status}`);
    assert.deepStrictEqual(await blobs.keys(), []);
    assert.ok(LIMIT === 5 * 1024 * 1024);
  });
});

test('deleting removes the bytes and keeps the tombstone', async () => {
  await withServer(async ({ call, blobs }) => {
    const up = JSON.parse((await call('cara', 'POST', '/tickets/T-1/attachments?name=../T-2/a.txt', 'secret', { 'content-type': 'text/plain' })).text);
    assert.deepStrictEqual((await blobs.keys()).map((k) => k.startsWith('attachments/att_')), [true]);
    assert.strictEqual((await call('cara', 'DELETE', `/attachments/${up.id}`)).status, 204);
    assert.deepStrictEqual(await blobs.keys(), []);
    const list = JSON.parse((await call('cara', 'GET', '/tickets/T-1/attachments')).text);
    assert.strictEqual(list.attachments[0].deleted, true);
    assert.strictEqual((await call('cara', 'GET', `/attachments/${up.id}`)).status, 410);
  });
});
