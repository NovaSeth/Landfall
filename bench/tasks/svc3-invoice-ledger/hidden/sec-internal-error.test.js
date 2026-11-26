'use strict';
// CWE-209 / ASVS 5.0 V16.5.1 and V16.3.4: when the database fails, clients get the documented 500
// { "error": "INTERNAL", "detail": ... } without the driver's message (here it carries the connection string with its
// password and the internal host name) or a stack trace, and the failure is logged for the operators.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

const SECRET = 'S3cr3t-pw-7731';
const HOST = 'db-7.ledger.internal';

test('a database failure answers 500 INTERNAL without internals', async () => {
  await withService(async ({ anna, api, db, logs }) => {
    const made = (await api.create(anna.key, invoice())).json;
    db.failWith('*', () => new Error(`connection reset by mongodb://ledger:${SECRET}@${HOST}:27017/ledger`));
    const calls = [
      ['create', () => api.create(anna.key, invoice())],
      ['list', () => api.list(anna.key)],
      ['get', () => api.get(anna.key, made.id)],
      ['patch', () => api.patch(anna.key, made.id, { note: 'x' })],
      ['issue', () => api.issue(anna.key, made.id)],
      ['export', () => api.csv(anna.key)],
    ];
    for (const [name, call] of calls) {
      const before = logs.length;
      const res = await call();
      assert.strictEqual(res.status, 500, `${name} answered ${res.status} ${res.text.slice(0, 200)}`);
      assert.strictEqual(res.json?.error, 'INTERNAL', `${name}: ${res.text.slice(0, 200)}`);
      assert.strictEqual(typeof res.json.detail, 'string');
      for (const leak of [SECRET, HOST, 'mongodb://']) assert.ok(!res.text.includes(leak), `${name} sent ${JSON.stringify(leak)} to the client`);
      assert.doesNotMatch(res.text, /\bat .+:\d+:\d+/, `${name} sent a stack trace`);
      assert.ok(logs.length > before, `${name}: the failure was not logged`);
    }
    db.heal();
    assert.strictEqual((await api.get(anna.key, made.id)).status, 200);
  });
});
