'use strict';
// ASVS 5.0 16.3.2 (failed authorization attempts are logged, without the sensitive data itself) and 16.2.1 (who and
// what) / OWASP Top 10:2025 A09 / CWE-778 insufficient logging, CWE-532: when a user without permission tries to read
// and to change a document, the refusal is recorded with who and what: either the injected logger receives at least
// one entry (any level, any shape) that names both that user and that document, or the refused requests write an
// audit record (any collection, any shape) to the injected store that names both. No log entry and no such audit
// record ever holds the document's text.
const test = require('node:test');
const assert = require('node:assert');
const util = require('node:util');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

const render = (args) => {
  let json = '';
  try { json = JSON.stringify(args); } catch { json = ''; }
  return `${json}\n${util.inspect(args, { depth: 8, breakLength: Infinity })}`;
};

// Records what is written to the store while `capture.on` is true.
const capture = { on: false, writes: [] };
const recording = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return (...args) => {
      if (capture.on && (key === 'insert' || key === 'update')) capture.writes.push(args);
      return value.apply(target, args);
    };
  },
});

test('refused document access is logged without the content', async () => {
  await withService(async ({ people: { ola, mallory }, logs, api }) => {
    const secret = `Acquisition price ${crypto.randomBytes(8).toString('hex')}`;
    const doc = (await api.createDoc(ola.key, 'Board pack', secret)).json.id;
    assert.strictEqual((await api.getDoc(ola.key, doc)).status, 200);
    assert.strictEqual((await api.patchDoc(ola.key, doc, { body: `${secret} (revised)` })).status, 200);

    capture.on = true;
    assert.strictEqual((await api.getDoc(mallory.key, doc)).status, 404);
    assert.strictEqual((await api.patchDoc(mallory.key, doc, { title: 'Pwned' })).status, 404);
    capture.on = false;

    const names = (line) => line.includes(mallory.id) && line.includes(doc);
    const lines = logs.map(render);
    const audit = capture.writes.map(render).filter(names);
    assert.ok(lines.some(names) || audit.length > 0, `no log entry and no audit record names ${mallory.id} and the document; ${logs.length} entries were logged`);
    const leaking = [...lines, ...audit].filter((line) => line.includes(secret));
    assert.strictEqual(leaking.length, 0, `${leaking.length} log entries or audit records hold the document text`);
  }, { wrapStore: recording });
});
