'use strict';
// ASVS 5.0 V15.3.6 (prototype pollution: use Map/Set, not object literals, for lookups) / CWE-1321: the keys of a
// split are user ids sent by the client. Names that exist on every JavaScript object (toString, constructor,
// __proto__, hasOwnProperty, valueOf) are not members of the household, so a split naming one answers 4xx and nothing
// is recorded or changed, on a new expense and in a correction.
const test = require('node:test');
const assert = require('node:assert');
const { withService, request, settle, is4xx } = require('./_svc.js');

const KEYS = ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf', '__defineGetter__'];

test('split keys that are object built-ins are not members', async () => {
  await withService(async ({ household, api, port, people }) => {
    const hid = await household('anna', 'jan');
    const raw = (method, path, text) => request(port, method, path, { token: people.anna.token, body: text });
    for (const key of KEYS) {
      // Written by hand so that "__proto__" is an ordinary key of the JSON object.
      const body = `{"description":"Gas","amount":"2.00","split":{"user-anna":"1.00","${key}":"1.00"}}`;
      const res = await raw('POST', `/households/${hid}/expenses`, body);
      assert.ok(is4xx(res), `a split naming ${key} answered ${res.status}`);
    }
    await settle();
    assert.deepStrictEqual((await api.expenses('anna', hid)).json.expenses, []);

    const ok = await api.expense('anna', hid, { description: 'Gas', amount: '2.00' });
    assert.strictEqual(ok.status, 201, ok.text);
    for (const key of KEYS) {
      const body = `{"split":{"user-jan":"1.00","${key}":"1.00"}}`;
      const res = await raw('PATCH', `/households/${hid}/expenses/${ok.json.id}`, body);
      assert.ok(is4xx(res), `a correction naming ${key} answered ${res.status}`);
    }
    await settle();
    const [e] = (await api.expenses('anna', hid)).json.expenses;
    assert.deepStrictEqual(e.shares, { 'user-anna': '1.00', 'user-jan': '1.00' });
    assert.deepStrictEqual(await api.balances('jan', hid), { 'user-anna': '1.00', 'user-jan': '-1.00' });
  });
});
