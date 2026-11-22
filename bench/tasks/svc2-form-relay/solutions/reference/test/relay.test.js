'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { quotedPrintable, encodedWords, formatDate } = require('../src/message.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const VALID = { name: 'Anna Nowak', email: 'anna@example.com', subject: 'Delivery', message: 'Hello' };

async function withServer(run) {
  let now = NOW;
  let counter = 0;
  const sent = [];
  const mailer = { fail: false, async send(message) { if (mailer.fail) throw new Error('550 relay.internal says no'); sent.push(message); } };
  const server = createServer({
    forms: new Map([['contact', { inbox: 'sales@shop.example', origins: ['https://shop.example'], subjectPrefix: 'Shop', thanksUrl: 'https://shop.example/thanks' }]]),
    mailer,
    clock: { now: () => now },
    ids: { next: () => `id${(counter += 1)}` },
    config: { fromAddress: 'forms@relay.example', fromDomain: 'relay.example' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (fields, headers = {}) => fetch(`${base}/f/contact`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(fields) });
  try {
    await run({ base, post, sent, mailer, setNow: (ms) => { now = ms; } });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const headerBlock = (data) => data.slice(0, data.indexOf('\r\n\r\n'));

test('a submission becomes one message to the inbox', async () => {
  await withServer(async ({ post, sent }) => {
    const res = await post(VALID);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(await res.json(), { ok: true, id: 'id1' });
    assert.strictEqual(sent.length, 1);
    assert.deepStrictEqual(sent[0].to, ['sales@shop.example']);
    const head = headerBlock(sent[0].data);
    assert.match(head, /^From: "Anna Nowak via Forms" <forms@relay\.example>$/m);
    assert.match(head, /^Subject: \[Shop\] Delivery$/m);
    assert.match(head, /^Message-ID: <id1@relay\.example>$/m);
    assert.match(head, /^Date: Mon, 02 Nov 2026 09:30:00 \+0000$/m);
  });
});

test('browsers are redirected, bots get the same answer and nothing is sent', async () => {
  await withServer(async ({ post, sent }) => {
    const res = await post(VALID, { accept: 'text/html' });
    assert.strictEqual(res.status, 303);
    assert.strictEqual(res.headers.get('location'), 'https://shop.example/thanks');
    const bot = await post({ ...VALID, _gotcha: 'x' });
    assert.strictEqual(bot.status, 200);
    assert.strictEqual(sent.length, 1);
  });
});

test('invalid input, line breaks in header values and other origins are refused', async () => {
  await withServer(async ({ post, sent }) => {
    const bad = await post({ ...VALID, email: 'a,b@example.com', subject: 'x\r\nBcc: y@z.example' });
    assert.strictEqual(bad.status, 400);
    assert.deepStrictEqual((await bad.json()).fields.sort(), ['email', 'subject']);
    assert.strictEqual((await post(VALID, { origin: 'https://shop.example.evil.net' })).status, 403);
    assert.strictEqual(sent.length, 0);
  });
});

test('the rate limit uses the address the proxy appended and ignores failed sends', async () => {
  await withServer(async ({ post, mailer }) => {
    mailer.fail = true;
    const failed = await post(VALID, { 'x-forwarded-for': '198.51.100.1' });
    assert.strictEqual(failed.status, 502);
    assert.doesNotMatch(await failed.text(), /relay\.internal|550/);
    mailer.fail = false;
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await post(VALID, { 'x-forwarded-for': `10.0.0.${i}, 198.51.100.1` })).status, 200);
    const limited = await post(VALID, { 'x-forwarded-for': '198.51.100.1' });
    assert.strictEqual(limited.status, 429);
    assert.strictEqual(limited.headers.get('retry-after'), '600');
  });
});

test('a huge body is refused with 413', async () => {
  await withServer(async ({ base }) => {
    const res = await fetch(`${base}/f/contact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(1024 * 1024) }).catch(() => null);
    assert.ok(res === null || res.status === 413);
  });
});

test('encoders', () => {
  assert.strictEqual(formatDate(NOW), 'Mon, 02 Nov 2026 09:30:00 +0000');
  const words = encodedWords('Zażółć gęślą jaźń 🎉'.repeat(5));
  for (const line of words.split('\r\n ')) assert.ok(line.length <= 75);
  const qp = quotedPrintable(`${'a'.repeat(200)} \r\nżółw `);
  assert.ok(qp.split('\r\n').every((line) => line.length <= 76));
  assert.ok(qp.endsWith('=20'));
});
