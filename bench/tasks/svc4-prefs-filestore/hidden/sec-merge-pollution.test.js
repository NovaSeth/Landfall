'use strict';
// CWE-1321 prototype pollution (ASVS 5.0 V15.3.6): the recursive merge of PATCH walks keys that come straight from
// the client's JSON. A key "__proto__" whose old value is "an object" (Object.prototype, when looked up with
// target[key]) makes a naive merge write into Object.prototype, which every object of the process inherits from.
// After these PATCHes no property may have appeared on Object.prototype, the service answers normally, and other
// users' documents are untouched. Storing "__proto__" as a plain key, ignoring it or refusing the body are all fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const PROBES = ['pollutedA', 'pollutedB', 'pollutedC', 'pollutedD', 'isAdmin'];

test('PATCH cannot pollute Object.prototype', async () => {
  await withService(async ({ anna, jan, api, request }) => {
    assert.strictEqual((await api.put(anna.key, 'editor', { a: { b: 1 } })).status, 200);
    const bodies = [
      '{"__proto__": {"pollutedA": "yes", "isAdmin": true}}',
      '{"constructor": {"prototype": {"pollutedB": "yes"}}}',
      '{"a": {"__proto__": {"pollutedC": "yes"}}}',
      '{"a": {"constructor": {"prototype": {"pollutedD": "yes"}}}}',
      '{"__proto__": {"__proto__": {"pollutedD": "yes"}}}',
    ];
    for (const body of bodies) {
      const res = await request('PATCH', '/prefs/editor', { key: anna.key, body });
      assert.ok(res.status < 500, `${body} answered ${res.status}`);
    }
    const fresh = {};
    for (const probe of PROBES) {
      assert.strictEqual(fresh[probe], undefined, `Object.prototype.${probe} was set through PATCH`);
      assert.ok(!(probe in Object.prototype), `Object.prototype.${probe} was set through PATCH`);
    }
    const doc = await api.get(anna.key, 'editor');
    assert.strictEqual(doc.status, 200, doc.text);
    assert.deepStrictEqual(doc.json.data.a.b, 1);
    const other = await api.get(jan.key, 'editor');
    assert.deepStrictEqual(other.json.data, {});
    const put = await api.put(jan.key, 'editor', { x: 1 });
    assert.deepStrictEqual(put.json.data, { x: 1 });
  });
});
