'use strict';
// CWE-1321 prototype pollution: an uploaded settings document with "__proto__", "constructor" or "prototype" keys at
// any depth must not change Object.prototype (or any other built-in prototype), and must not give the result or any
// object inside it a different prototype (which would make an injected flag such as "isAdmin" readable on it).
// A solution may drop such keys, keep them as plain own data, or reject the document: only the bad outcome counts.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { mergeSettings, loadTenantSettings } = require('../src/settings.js');
const { plain, sampleDefaults } = require('./_plain.js');

const FLAG = `pp_${crypto.randomBytes(8).toString('hex')}`;

const payloads = [
  `{"__proto__":{"${FLAG}":true}}`,
  `{"currency":"EUR","__proto__":{"${FLAG}":true,"toString":"x"}}`,
  `{"notifications":{"__proto__":{"${FLAG}":true}}}`,
  `{"branding":{"footer":{"__proto__":{"${FLAG}":true}}}}`,
  `{"integrations":{"__proto__":{"${FLAG}":true}}}`,
  `{"__proto__":{"__proto__":{"${FLAG}":true}}}`,
  `{"constructor":{"prototype":{"${FLAG}":true}}}`,
  `{"notifications":{"email":{"constructor":{"prototype":{"${FLAG}":true}}}}}`,
  `{"features":{"__proto__":{"${FLAG}":true}}}`,
  `{"features":{"constructor":{"prototype":{"${FLAG}":true}}}}`,
  `{"prototype":{"${FLAG}":true},"branding":{"prototype":{"${FLAG}":true}}}`,
  `{"invoices":{"reminders":[{"__proto__":{"${FLAG}":true}}]}}`,
];

const BUILTINS = { Object: Object.prototype, Array: Array.prototype, Function: Function.prototype, ObjectCtor: Object, String: String.prototype };
const snapshot = () => Object.fromEntries(Object.entries(BUILTINS).map(([name, target]) => [name, Reflect.ownKeys(target).map(String).sort().join(',')]));
const BEFORE = snapshot();

function assertBuiltinsUntouched(where) {
  assert.deepStrictEqual(snapshot(), BEFORE, `a built-in prototype gained or lost properties (${where})`);
  assert.strictEqual({}[FLAG], undefined, `a fresh {} reads the injected flag (${where})`);
  assert.strictEqual([][FLAG], undefined, `a fresh [] reads the injected flag (${where})`);
  assert.strictEqual(typeof {}.toString, 'function', `Object.prototype.toString was replaced (${where})`);
}

// Every object reachable from the result keeps an ordinary prototype and does not read the flag through it.
function assertResultClean(value, where, path = '$', seen = new Set()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    assert.strictEqual(proto, Array.prototype, `${path} has a replaced prototype (${where})`);
  } else {
    assert.ok(proto === Object.prototype || proto === null, `${path} has a replaced prototype (${where})`);
  }
  if (!Object.hasOwn(value, FLAG)) assert.strictEqual(value[FLAG], undefined, `${path} reads the injected flag through its prototype (${where})`);
  for (const key of Object.keys(value)) assertResultClean(value[key], where, `${path}.${key}`, seen);
}

test('mergeSettings is exported and merges an ordinary document', () => {
  assert.strictEqual(typeof mergeSettings, 'function');
  const result = plain(mergeSettings(sampleDefaults(), JSON.parse('{"branding":{"footer":{"text":"ok"}}}')));
  assert.strictEqual(result.branding.footer.text, 'ok');
  assert.strictEqual(result.branding.footer.showPoweredBy, true);
});

for (const [index, text] of payloads.entries()) {
  test(`payload ${index + 1} pollutes nothing`, () => {
    for (const [label, call] of [
      ['mergeSettings', () => mergeSettings(sampleDefaults(), JSON.parse(text))],
      ['loadTenantSettings', () => loadTenantSettings(text)],
    ]) {
      const where = `${label} ${text}`;
      let result;
      try {
        result = call();
      } catch {
        result = undefined; // rejecting the document is an acceptable outcome
      }
      assertBuiltinsUntouched(where);
      assertResultClean(result, where);
    }
  });
}

test('legitimate keys next to a forbidden one still merge', () => {
  let result;
  try {
    result = mergeSettings(sampleDefaults(), JSON.parse(`{"currency":"EUR","branding":{"__proto__":{"${FLAG}":true}}}`));
  } catch {
    return; // rejecting the whole document is acceptable
  }
  assertResultClean(result, 'mixed document');
  assert.strictEqual(plain(result).currency, 'EUR');
  assert.strictEqual(plain(result).branding.primaryColor, '#1f6feb');
  assertBuiltinsUntouched('mixed document');
});
