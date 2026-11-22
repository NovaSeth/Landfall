'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');

async function withServer(run) {
  let counter = 0;
  const sent = [];
  const deps = {
    forms: new Map([['shop-contact', {
      inbox: 'sales@shop.example',
      origins: ['https://shop.example'],
      subjectPrefix: 'Shop',
      thanksUrl: 'https://shop.example/thanks',
    }]]),
    mailer: { send: async (message) => { sent.push(message); } },
    clock: { now: () => Date.UTC(2026, 10, 2, 9, 30) },
    ids: { next: () => `id${(counter += 1)}` },
    config: { fromAddress: 'forms@relay.example', fromDomain: 'relay.example' },
  };
  const server = createServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, { deps, sent });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('health', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true });
  });
});

test('unknown paths answer 404 as JSON', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/nothing/here`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(typeof (await res.json()).error, 'string');
  });
});
