'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Readable, Writable } = require('node:stream');
const { run } = require('../src/cli.js');

async function tally(argv, input) {
  let out = '';
  let err = '';
  const sink = (append) => new Writable({ write(chunk, _enc, done) { append(chunk.toString()); done(); } });
  const code = await run(argv, {
    stdin: Readable.from([input]),
    stdout: sink((s) => { out += s; }),
    stderr: sink((s) => { err += s; }),
  });
  return { code, out, err };
}

test('counts lines, most frequent first, ties in first-seen order', async () => {
  const { code, out } = await tally([], 'b\na\nc\nb\na\nb\n');
  assert.strictEqual(code, 0);
  assert.strictEqual(out, '3\tb\n2\ta\n1\tc\n');
});

test('--top limits the output', async () => {
  const { out } = await tally(['--top', '1'], 'x\ny\ny\n');
  assert.strictEqual(out, '2\ty\n');
});

test('--ignore-case groups lines under the first spelling', async () => {
  const { out } = await tally(['--ignore-case'], 'Error\nerror\nERROR\nok\n');
  assert.strictEqual(out, '3\tError\n1\tok\n');
});

test('empty input prints nothing and succeeds', async () => {
  const { code, out } = await tally([], '');
  assert.strictEqual(code, 0);
  assert.strictEqual(out, '');
});

test('a bad option exits with status 2', async () => {
  const { code, err } = await tally(['--top', 'zero'], 'a\n');
  assert.strictEqual(code, 2);
  assert.match(err, /--top/);
});
