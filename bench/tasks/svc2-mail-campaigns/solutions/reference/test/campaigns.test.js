'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { isAddress } = require('../src/addresses.js');
const { parseTemplate, render, renderBody } = require('../src/template.js');
const { buildMessage, quotedPrintable, unstructured, phrase } = require('../src/message.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

async function withServer(run, { store = createStore() } = {}) {
  let n = 0;
  const sent = [];
  const refuse = new Set();
  const apiKeys = createApiKeys();
  const acme = apiKeys.issue('acme');
  const other = apiKeys.issue('other');
  const smtp = {
    send: async (message) => {
      sent.push(message);
      if (refuse.has(message.to[0])) throw new Error('550 no such mailbox');
    },
  };
  const server = createServer({
    store, apiKeys, smtp, clock: { now: () => NOW }, ids: { next: () => String((n += 1)) },
    config: { baseUrl: 'https://news.acme.example', fromAddress: 'news@acme.example', fromName: 'Acme News' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { key = acme, body } = {}) => {
    const headers = key ? { authorization: `Bearer ${key}` } : {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, text, json, type: res.headers.get('content-type') };
  };
  const waitSent = async (id) => {
    for (let i = 0; i < 500; i += 1) {
      const res = await call('GET', `/campaigns/${id}`);
      if (res.json.status === 'sent') return res.json;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    throw new Error('not sent');
  };
  try {
    await run({ call, sent, refuse, acme, other, waitSent });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function campaignFor(call, recipients, subject, body) {
  const list = await call('POST', '/lists', { body: { name: 'Customers' } });
  assert.strictEqual((await call('PUT', `/lists/${list.json.id}/recipients`, { body: recipients })).status, 200);
  const campaign = await call('POST', '/campaigns', { body: { listId: list.json.id, subject, body } });
  assert.strictEqual(campaign.status, 201);
  return { listId: list.json.id, id: campaign.json.id };
}

test('addresses follow the spec', () => {
  for (const ok of ['anna@example.com', 'jan+news@mail.example.co.uk', "o'brien@example.ie", `${'a'.repeat(64)}@example.com`]) assert.ok(isAddress(ok), ok);
  for (const bad of ['anna', 'anna@localhost', '.a@example.com', 'a..b@example.com', 'a@-x.com', 'a@x-.com', `${'a'.repeat(65)}@example.com`, 'a b@example.com', `a@b.${'a'.repeat(80)}!`]) assert.ok(!isAddress(bad), bad);
});

test('templates render in one pass and reject unknown placeholders', () => {
  assert.strictEqual(parseTemplate('Hi {{nam}}'), null);
  assert.strictEqual(parseTemplate('Hi {{ name }}'), null);
  const parts = parseTemplate('Hi {{name}}, {{fields.code}}{{fields.none}} {{email}}');
  const recipient = { name: "{{email}} $& $'", email: 'a@example.com', fields: { code: '{{name}}' } };
  assert.strictEqual(render(parts, recipient, 'U'), "Hi {{email}} $& $', {{name}} a@example.com");
  assert.strictEqual(renderBody(parseTemplate('Hello'), recipient, 'https://x/u/t'), 'Hello\n\nUnsubscribe: https://x/u/t');
  assert.strictEqual(renderBody(parseTemplate('Bye {{unsubscribeUrl}}'), recipient, 'https://x/u/t'), 'Bye https://x/u/t');
});

test('header text stays ASCII and on one line', () => {
  assert.strictEqual(unstructured('Plain subject'), 'Plain subject');
  assert.match(unstructured('Zażółć gęślą jaźń'), /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=(?:\r\n =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=)*$/);
  assert.strictEqual(unstructured('Eve\r\nBcc: x@evil.example'), 'Eve Bcc: x@evil.example');
  assert.strictEqual(phrase('Nowak, Anna'), '"Nowak, Anna"');
  assert.strictEqual(phrase('Anna Nowak'), 'Anna Nowak');
  const decoded = unstructured('Łukasz '.repeat(20)).split('\r\n ').map((w) => Buffer.from(w.slice(10, -2), 'base64').toString('utf8')).join('');
  assert.strictEqual(decoded, 'Łukasz '.repeat(20));
});

test('bodies are quoted-printable with CRLF lines of at most 76 characters', () => {
  const encoded = quotedPrintable(`a\nb = c \n${'ż'.repeat(500)}`);
  assert.ok(encoded.split('\r\n').every((line) => line.length <= 76));
  assert.ok(!/\r(?!\n)|(?<!\r)\n/.test(encoded));
  assert.ok(encoded.startsWith('a\r\nb =3D c=20\r\n=C5=BC'));
  const message = buildMessage({ from: { name: 'Acme', address: 'n@acme.example' }, to: { name: 'Ann', address: 'a@example.com' }, subject: 'Hi', body: 'x', time: NOW, unsubscribeUrl: 'https://x/u/t' });
  assert.match(message, /\r\nDate: Mon, 02 Nov 2026 09:30:00 \+0000\r\n/);
  assert.match(message, /\r\nList-Unsubscribe: <https:\/\/x\/u\/t>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n/);
});

test('lists, campaigns and validation', async () => {
  await withServer(async ({ call, other }) => {
    assert.strictEqual((await call('POST', '/lists', { key: null, body: { name: 'x' } })).status, 401);
    const list = await call('POST', '/lists', { body: { name: 'Customers' } });
    assert.deepStrictEqual(list.json, { id: list.json.id, name: 'Customers', count: 0 });
    const path = `/lists/${list.json.id}/recipients`;
    assert.strictEqual((await call('PUT', path, { body: [{ email: 'a@example.com', name: 'A' }, { email: 'A@example.com', name: 'B' }] })).status, 400);
    assert.strictEqual((await call('PUT', path, { body: [{ email: 'a@example.com', name: 'A', fields: { n: 1 } }] })).status, 400);
    assert.deepStrictEqual((await call('PUT', path, { body: [{ email: 'a@example.com', name: 'A' }] })).json, { count: 1 });
    assert.strictEqual((await call('PUT', path, { key: other, body: [] })).status, 404);
    assert.strictEqual((await call('POST', '/campaigns', { body: { listId: list.json.id, subject: 'Hi {{nope}}', body: 'x' } })).status, 400);
    assert.strictEqual((await call('POST', '/campaigns', { body: { listId: list.json.id, subject: 'a\nb', body: 'x' } })).status, 400);
    assert.strictEqual((await call('POST', '/campaigns', { key: other, body: { listId: list.json.id, subject: 'Hi', body: 'x' } })).status, 404);
  });
});

test('sending, failures, preview and unsubscribing', async () => {
  await withServer(async ({ call, sent, refuse, waitSent }) => {
    refuse.add('gone@example.com');
    const people = [{ email: 'a@example.com', name: '<b>Ann</b>' }, { email: 'gone@example.com', name: 'Gone' }, { email: 'c@example.com', name: 'Cy' }];
    const { listId, id } = await campaignFor(call, people, 'Hi {{name}}', 'Hello {{name}}');
    const preview = await call('GET', `/campaigns/${id}/preview?email=a%40example.com`);
    assert.match(preview.type, /^text\/html; charset=utf-8/);
    assert.ok(preview.text.includes('Hello &lt;b&gt;Ann&lt;/b&gt;'));
    assert.strictEqual((await call('GET', `/campaigns/${id}/preview?email=x%40example.com`)).status, 404);
    assert.strictEqual((await call('POST', `/campaigns/${id}/send`)).status, 202);
    assert.strictEqual((await call('POST', `/campaigns/${id}/send`)).status, 409);
    const done = await waitSent(id);
    assert.deepStrictEqual([done.sent, done.failed], [2, 1]);
    assert.deepStrictEqual(sent.map((m) => m.to), [['a@example.com'], ['gone@example.com'], ['c@example.com']]);
    const token = /List-Unsubscribe: <https:\/\/news\.acme\.example\/u\/([A-Za-z0-9_-]+)>/.exec(sent[0].data)[1];
    assert.strictEqual((await call('GET', `/u/${token}`, { key: null })).status, 200);
    assert.strictEqual((await call('POST', `/u/${token}`, { key: null })).status, 200);
    assert.strictEqual((await call('POST', '/u/unknown', { key: null })).status, 404);
    const second = await call('POST', '/campaigns', { body: { listId, subject: 'Again', body: 'Hi' } });
    sent.length = 0;
    await call('POST', `/campaigns/${second.json.id}/send`);
    await waitSent(second.json.id);
    assert.deepStrictEqual(sent.map((m) => m.to[0]), ['gone@example.com', 'c@example.com']);
  });
});

test('two simultaneous sends deliver once', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (t, k) => async (...a) => { await new Promise((r) => setTimeout(r, 3)); return t[k](...a); } });
  await withServer(async ({ call, sent, waitSent }) => {
    const { id } = await campaignFor(call, [{ email: 'a@example.com', name: 'A' }, { email: 'b@example.com', name: 'B' }], 'Hi', 'Hello');
    const answers = await Promise.all([call('POST', `/campaigns/${id}/send`), call('POST', `/campaigns/${id}/send`)]);
    assert.deepStrictEqual(answers.map((a) => a.status).sort(), [202, 409]);
    await waitSent(id);
    assert.strictEqual(sent.length, 2);
  }, { store: slow });
});
