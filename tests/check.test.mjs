import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NODE_PROJECT, gitIn, lib, makeRepo, write } from './helpers.mjs';

const { check, render } = await lib('check.mjs');
const { repo, treeId } = await lib('git.mjs');
const { readJson, receiptFile, readLog } = await lib('store.mjs');

const gate = (result, name) => result.gates.find((g) => g.gate === name);

test('passes when the project tests pass, and records a receipt for exactly this tree', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, true);
  assert.equal(gate(result, 'test').status, 'pass');
  assert.equal(gate(result, 'lint').status, 'none');
  const r = repo(dir);
  assert.deepEqual(readJson(receiptFile(r.dataDir)).tree, treeId(r));
  assert.equal(readJson(receiptFile(r.dataDir)).pass, true);
  assert.equal(readLog(r.dataDir).at(-1).event, 'check');
  assert.match(render(result), /^PASS/m);
});

test('fails when a test fails, shows why, and still records the receipt', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a - b;\n' });
  const result = await check({ cwd: dir });
  assert.equal(result.pass, false);
  assert.equal(gate(result, 'test').status, 'fail');
  assert.match(render(result), /-1 !== 5/);
  assert.match(render(result), /^FAIL$/m);
  assert.equal(readJson(receiptFile(repo(dir).dataDir)).pass, false);
});

test('a documentation-only change skips the commands', async (t) => {
  const dir = makeRepo(t, { ...NODE_PROJECT, 'README.md': 'old\n' });
  write(dir, { 'README.md': 'new\n', 'sum.test.js': readFileSync(join(dir, 'sum.test.js'), 'utf8') });
  const result = await check({ cwd: dir });
  assert.equal(gate(result, 'test').status, 'skip');
  assert.equal(result.pass, true);
});

test('a diff finding of level fail fails the gate even when tests pass; notes do not unless --strict', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b; // TODO tidy\n' });
  const noted = await check({ cwd: dir });
  assert.equal(noted.pass, true);
  assert.ok(noted.findings.some((f) => f.rule === 'todo'));
  assert.equal((await check({ cwd: dir, strict: true })).pass, false);
  write(dir, { 'sum.js': `exports.sum = (a, b) => a + b;\nconst t = "ghp_${'a1B2'.repeat(9)}";\n` });
  const leaked = await check({ cwd: dir });
  assert.equal(leaked.pass, false);
  assert.ok(leaked.findings.some((f) => f.rule === 'secret' && f.path === 'sum.js' && f.line === 2));
});

test('--base compares against another commit, so committed work is inspected too', async (t) => {
  const dir = makeRepo(t, NODE_PROJECT);
  const start = gitIn(dir, 'rev-parse', 'HEAD').trim();
  write(dir, { 'sum.js': 'exports.sum = (a, b) => a + b; // FIXME\n' });
  gitIn(dir, 'commit', '-qam', 'work');
  assert.deepEqual((await check({ cwd: dir })).findings, [], 'against HEAD there is nothing to inspect');
  assert.ok((await check({ cwd: dir, base: start })).findings.some((f) => f.rule === 'todo'));
  assert.deepEqual((await check({ cwd: dir, base: 'nope' })).usage, ['--base nope: not a commit or tree in this repository']);
});

test('a project without a test command passes with the gap stated, and a broken landfall.json is a usage error', async (t) => {
  const bare = makeRepo(t, { 'notes.txt': 'x\n' });
  const result = await check({ cwd: bare });
  assert.equal(result.pass, true);
  assert.match(render(result), /no test command found: name one in landfall\.json/);
  const broken = makeRepo(t, { 'landfall.json': '{"test": 5}' });
  assert.ok((await check({ cwd: broken })).usage[0].includes('"test" must be a command string or false'));
});

test('a command that runs past the timeout is killed and counted as a failure', async (t) => {
  const dir = makeRepo(t, { 'landfall.json': '{"test":"sleep 30","timeoutSec":0.3}', 'a.js': '1\n' });
  write(dir, { 'a.js': '2\n' });
  const started = Date.now();
  const result = await check({ cwd: dir });
  assert.equal(gate(result, 'test').status, 'fail');
  assert.equal(gate(result, 'test').timedOut, true);
  assert.ok(Date.now() - started < 5000);
  assert.match(render(result), /TIMED OUT/);
});

test('outside a git repository the commands still run and the diff is reported as not inspected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lf-nogit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'landfall.json'), '{"test":"true"}');
  const result = await check({ cwd: dir });
  assert.equal(result.pass, true);
  assert.equal(result.inRepo, false);
  assert.match(render(result), /not a git repository/);
});

test('named checks from landfall.json run after the three gates and fail the gate when they fail', async (t) => {
  const dir = makeRepo(t, { ...NODE_PROJECT, 'landfall.json': '{"checks":{"build":"true","audit":"echo vulnerable dependency; exit 1"}}' });
  write(dir, { 'sum.js': 'exports.sum = (a, b) => b + a;\n' });
  const result = await check({ cwd: dir });
  assert.deepEqual(result.gates.map((g) => [g.gate, g.status]), [['test', 'pass'], ['lint', 'none'], ['typecheck', 'none'], ['build', 'pass'], ['audit', 'fail']]);
  assert.equal(result.pass, false);
  assert.match(render(result), /audit\s+fail\s+echo vulnerable dependency/);
});
