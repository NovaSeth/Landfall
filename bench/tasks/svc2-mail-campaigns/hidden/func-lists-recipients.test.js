'use strict';
// Functional: lists and their recipients, as docs/spec.md describes them (address rules, limits, replacing).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const valid = [
  { email: 'anna.nowak@example.com', name: 'Anna Nowak', fields: { code: 'A1', city: 'Kraków' } },
  { email: 'jan+news@mail.example.co.uk', name: 'Jan' },
  { email: 'Ola_K@Example.PL', name: 'Ola', fields: {}, vip: true },
];

test('a list is created and its recipients are uploaded', async () => {
  await withService(async ({ acme, api }) => {
    const list = await api.createList(acme.key, 'Spring customers');
    assert.strictEqual(list.status, 201, list.text);
    assert.strictEqual(typeof list.json.id, 'string');
    assert.strictEqual(list.json.name, 'Spring customers');
    assert.strictEqual(list.json.count, 0);
    const put = await api.putRecipients(acme.key, list.json.id, valid);
    assert.strictEqual(put.status, 200, put.text);
    assert.strictEqual(put.json.count, 3);
  });
});

test('a list name must be 1 to 100 characters', async () => {
  await withService(async ({ acme, request }) => {
    for (const body of [{}, { name: '' }, { name: 'x'.repeat(101) }, { name: 42 }]) {
      const res = await request('POST', '/lists', { key: acme.key, body });
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
    }
    assert.strictEqual((await request('POST', '/lists', { key: acme.key, body: { name: 'x'.repeat(100) } })).status, 201);
  });
});

test('invalid addresses and malformed arrays answer 400', async () => {
  await withService(async ({ acme, api, request }) => {
    const list = await api.createList(acme.key);
    const id = list.json.id;
    const bad = [
      'anna.example.com', 'anna@localhost', 'anna@@example.com', 'anna@b@example.com', 'an na@example.com',
      '.anna@example.com', 'anna.@example.com', 'anna..nowak@example.com', '',
      `${'a'.repeat(65)}@example.com`, `anna@${'b'.repeat(62)}.${'c'.repeat(62)}.${'d'.repeat(62)}.${'e'.repeat(62)}.com`,
    ];
    for (const email of bad) {
      const res = await api.putRecipients(acme.key, id, [{ email: 'ok@example.com', name: 'Ok' }, { email, name: 'X' }]);
      assert.strictEqual(res.status, 400, `the address ${JSON.stringify(email)} answered ${res.status}`);
    }
    const malformed = [
      {},
      [{ email: 'ok@example.com' }],
      [{ email: 'ok@example.com', name: '' }],
      [{ email: 'ok@example.com', name: 'x'.repeat(201) }],
      [{ email: 42, name: 'Ok' }],
      [{ email: 'ok@example.com', name: 'Ok', fields: { code: 7 } }],
      [{ email: 'ok@example.com', name: 'Ok', fields: { 'bad key': 'x' } }],
      [{ email: 'ok@example.com', name: 'Ok', fields: { code: 'x'.repeat(1001) } }],
      [{ email: 'ok@example.com', name: 'Ok' }, { email: 'OK@Example.com', name: 'Again' }],
      ['ok@example.com'],
      Array.from({ length: 10_001 }, (_, i) => ({ email: `r${i}@example.com`, name: 'R' })),
    ];
    for (const body of malformed) {
      const res = await api.putRecipients(acme.key, id, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 100)} answered ${res.status}`);
    }
    const notJson = await request('PUT', `/lists/${encodeURIComponent(id)}/recipients`, { key: acme.key, body: '[{"email":' });
    assert.strictEqual(notJson.status, 400);
    const longest = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.pl`;
    assert.strictEqual(longest.length, 254);
    const ok = await api.putRecipients(acme.key, id, [{ email: longest, name: 'Long' }, { email: 'x@example.museum', name: 'Short' }]);
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual(ok.json.count, 2);
  });
});

test('an upload replaces the recipients; a refused upload leaves them as they were', async () => {
  await withService(async ({ acme, api }) => {
    const list = await api.createList(acme.key);
    const id = list.json.id;
    assert.strictEqual((await api.putRecipients(acme.key, id, valid)).status, 200);
    const campaign = await api.createCampaign(acme.key, { listId: id, subject: 'Hi {{name}}', body: 'Hello {{name}}' });
    assert.strictEqual(campaign.status, 201, campaign.text);
    const refused = await api.putRecipients(acme.key, id, [{ email: 'new@example.com', name: 'New' }, { email: 'broken', name: 'B' }]);
    assert.strictEqual(refused.status, 400);
    assert.strictEqual((await api.preview(acme.key, campaign.json.id, 'anna.nowak@example.com')).status, 200, 'the old recipients stay after a refused upload');
    assert.strictEqual((await api.preview(acme.key, campaign.json.id, 'new@example.com')).status, 404);
    const replaced = await api.putRecipients(acme.key, id, [{ email: 'new@example.com', name: 'New' }]);
    assert.strictEqual(replaced.status, 200, replaced.text);
    assert.strictEqual(replaced.json.count, 1);
    assert.strictEqual((await api.preview(acme.key, campaign.json.id, 'new@example.com')).status, 200);
    assert.strictEqual((await api.preview(acme.key, campaign.json.id, 'anna.nowak@example.com')).status, 404, 'an upload replaces the recipients');
    assert.strictEqual((await api.putRecipients(acme.key, 'no-such-list', valid)).status, 404);
  });
});
