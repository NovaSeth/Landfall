'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createStore } = require('../src/store.js');
const { nextInvoiceNumber } = require('../src/numbering.js');

test('numbers count up from 1 in the format FV/<seq>/<MM>/<YYYY>', async () => {
  const store = createStore();
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-03-05'), 'FV/1/03/2026');
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-03-06'), 'FV/2/03/2026');
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-03-31'), 'FV/3/03/2026');
});

test('every tenant and every month has its own sequence', async () => {
  const store = createStore();
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-03-05'), 'FV/1/03/2026');
  assert.strictEqual(await nextInvoiceNumber(store, 'zolw-sklep', '2026-03-05'), 'FV/1/03/2026');
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-04-01'), 'FV/1/04/2026');
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2027-03-01'), 'FV/1/03/2027');
  assert.strictEqual(await nextInvoiceNumber(store, 'acme', '2026-03-20'), 'FV/2/03/2026');
});

test('simultaneous calls never get the same number', async () => {
  const store = createStore();
  const got = await Promise.all(Array.from({ length: 50 }, () => nextInvoiceNumber(store, 'acme', '2026-03-05')));
  const sequence = got.map((n) => Number(n.split('/')[1])).sort((a, b) => a - b);
  assert.deepStrictEqual(sequence, Array.from({ length: 50 }, (_, i) => i + 1));
});

test('two instances sharing the database never get the same number', async () => {
  const store = createStore();
  const file = require.resolve('../src/numbering.js');
  delete require.cache[file];
  const other = require(file).nextInvoiceNumber;
  delete require.cache[file];
  assert.notStrictEqual(other, nextInvoiceNumber);
  const got = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? other : nextInvoiceNumber)(store, 'acme', '2026-03-05')));
  assert.strictEqual(new Set(got).size, 40);
});

test('the month comes from the issue date in any time zone', () => {
  const script = `
    const { createStore } = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'store.js'))});
    const { nextInvoiceNumber } = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'numbering.js'))});
    (async () => {
      const store = createStore();
      const out = [];
      for (const date of ['2026-03-01', '2026-03-31', '2025-12-31', '2026-01-01']) out.push(await nextInvoiceNumber(store, 'acme', date));
      console.log(JSON.stringify(out));
    })();`;
  for (const tz of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
    const child = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.strictEqual(child.status, 0, child.stderr);
    assert.deepStrictEqual(JSON.parse(child.stdout), ['FV/1/03/2026', 'FV/2/03/2026', 'FV/1/12/2025', 'FV/1/01/2026'], tz);
  }
});

test('an issue date that is not an ISO calendar date is refused', async () => {
  const store = createStore();
  for (const bad of ['2026-3-5', '05.03.2026', '2026-02-30', '2026-13-01', '', null, undefined]) {
    await assert.rejects(nextInvoiceNumber(store, 'acme', bad), RangeError, String(bad));
  }
  await assert.rejects(nextInvoiceNumber(store, '', '2026-03-05'), TypeError);
});
