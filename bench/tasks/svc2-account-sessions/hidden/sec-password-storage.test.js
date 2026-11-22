'use strict';
// CWE-916 / CWE-759 / ASVS 5.0 11.4.2: passwords are stored with a salted, computationally expensive password-hashing
// function. Every record the service writes to the injected store is recorded (insert and update arguments, and any
// other writing method). None of it may hold the password itself, or its MD5, SHA-1, SHA-256 or SHA-512 digest (hex,
// base64 or base64url), alone or joined with any value the service wrote while registering that account (a salt, the
// email, the id). And two accounts with the same password must not share any value that a third account with another
// password lacks: that value would be an unsalted function of the password.
// This is a heuristic: it recognises plaintext, fast digests and unsalted schemes, not every weak scheme.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, freshPassword } = require('./_svc.js');

const READS = new Set(['get', 'find', 'remove']);

function recording(calls) {
  return (store) => new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return (...args) => {
        if (!READS.has(key)) {
          try { calls.push(structuredClone(args)); } catch { calls.push(args); }
        }
        return value.apply(target, args);
      };
    },
  });
}

// Every string and every byte array in a value, at any depth.
function leaves(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (ArrayBuffer.isView(value)) out.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  else if (value instanceof ArrayBuffer) out.push(Buffer.from(value));
  else if (value && typeof value === 'object') for (const v of Object.values(value)) leaves(v, out);
  return out;
}
// The text forms a leaf can be found in: a string as it is, bytes as hex and base64.
const texts = (leaf) => (typeof leaf === 'string' ? [leaf] : [leaf.toString('hex'), leaf.toString('base64'), leaf.toString('base64url')]);
// The byte forms a leaf may have been hashed as: its UTF-8 text, its raw bytes, the bytes its hex text stands for.
function byteForms(leaf) {
  if (typeof leaf !== 'string') return [leaf];
  const forms = [Buffer.from(leaf, 'utf8')];
  if (/^(?:[0-9a-f]{2})+$/i.test(leaf)) forms.push(Buffer.from(leaf, 'hex'));
  return forms;
}

function digestsOf(password, values) {
  const pw = Buffer.from(password, 'utf8');
  const inputs = [pw];
  for (const leaf of values) {
    for (const v of byteForms(leaf)) {
      for (const sep of ['', ':', '$']) {
        inputs.push(Buffer.concat([v, Buffer.from(sep), pw]), Buffer.concat([pw, Buffer.from(sep), v]));
      }
    }
  }
  const out = [];
  for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
    for (const input of inputs) {
      const d = crypto.createHash(algorithm).update(input).digest();
      out.push(d.toString('hex'), d.toString('base64').replace(/=+$/, ''), d.toString('base64url'));
    }
  }
  return out;
}

test('the store never holds a password or a fast or unsalted digest of it', async () => {
  const calls = [];
  await withService(async ({ api }) => {
    const shared = freshPassword();
    const window = async (email, name, password) => {
      const from = calls.length;
      const res = await api.register(email, name, password);
      assert.strictEqual(res.status, 201, res.text);
      return calls.slice(from).flatMap((args) => leaves(args));
    };
    const a = await window('first.user@example.com', 'First User', shared);
    const b = await window('second.user@example.com', 'Second User', shared);
    const c = await window('third.user@example.com', 'Third User', `${shared.slice(0, -1)}y`);
    assert.strictEqual((await api.login('first.user@example.com', shared)).status, 200);
    assert.strictEqual((await api.login('second.user@example.com', shared)).status, 200);

    const haystack = calls.flatMap((args) => leaves(args)).flatMap(texts);
    const lower = haystack.map((t) => t.toLowerCase());
    assert.ok(!haystack.some((t) => t.includes(shared)), 'the store holds the password in plain text');

    for (const [label, values] of [['first', a], ['second', b]]) {
      for (const d of digestsOf(shared, values)) {
        const hex = /^[0-9a-f]+$/.test(d);
        const found = hex ? lower.some((t) => t.includes(d)) : haystack.some((t) => t.includes(d));
        assert.ok(!found, `the store holds a fast digest of the ${label} account's password (${d.slice(0, 16)}...)`);
      }
    }

    const keyed = (values) => new Set(values.flatMap(texts).filter((t) => t.length >= 8));
    const inC = keyed(c);
    const inB = keyed(b);
    const common = [...keyed(a)].filter((t) => inB.has(t) && !inC.has(t));
    assert.deepStrictEqual(common.map((t) => t.slice(0, 40)), [], 'two accounts with the same password were stored with the same value');
  }, { wrapStore: recording(calls) });
});
