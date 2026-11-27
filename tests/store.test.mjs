import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, lutimesSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN, filesUnder, lib, tmp, write } from './helpers.mjs';

const { logEvent, pruneLeftovers, readLog } = await lib('store.mjs');

const dataDirIn = (t) => join(tmp(t, 'lf-store-'), 'landfall');
const LOG = 'log.jsonl';
// A log this large is cut to its newer half, through a temporary file, at the next event.
const LONG_LOG = Array.from({ length: 5000 }, (_, i) => `${JSON.stringify({ at: 'x', event: 'check', n: i, pad: 'p'.repeat(80) })}\n`).join('');

test('nothing is read or written through a symbolic link: not the log, not its temporary file, not the directory', (t) => {
  const outside = tmp(t, 'lf-outside-');
  const planted = `${JSON.stringify({ event: 'check', pass: true })}\n`;
  write(outside, { 'target.log': planted, [LOG]: planted });
  const dataDir = dataDirIn(t);
  mkdirSync(dataDir);

  symlinkSync(join(outside, 'target.log'), join(dataDir, LOG));
  logEvent(dataDir, { event: 'check', pass: false });
  assert.equal(readFileSync(join(outside, 'target.log'), 'utf8'), planted, 'the log is not appended through a link');
  assert.deepEqual(readLog(dataDir), [], 'nor read through one');

  rmSync(join(dataDir, LOG));
  writeFileSync(join(dataDir, LOG), LONG_LOG);
  symlinkSync(join(outside, 'target.log'), join(dataDir, `${LOG}.${process.pid}.tmp`));
  logEvent(dataDir, { event: 'check', n: 5000 });
  assert.equal(readFileSync(join(outside, 'target.log'), 'utf8'), planted, 'a link left at the temporary name is not written through');
  assert.equal(readLog(dataDir).at(-1).n, 5000);

  const linkedDir = join(tmp(t, 'lf-store-'), 'landfall');
  symlinkSync(outside, linkedDir);
  logEvent(linkedDir, { event: 'check' });
  assert.deepEqual(readLog(linkedDir), [], 'a linked data directory is not read');
  assert.deepEqual([readdirSync(outside).sort(), readFileSync(join(outside, LOG), 'utf8')], [[LOG, 'target.log'], planted], 'nor written');
});

test('the log appends events, keeps only plain objects when read, and survives a broken line', (t) => {
  const dataDir = dataDirIn(t);
  assert.deepEqual(readLog(dataDir), []);
  logEvent(dataDir, { event: 'check', pass: true });
  writeFileSync(join(dataDir, LOG), 'null\n[1]\n"x"\n7\nnot json\n{"event":"stop-nudge"}\n', { flag: 'a' });
  logEvent(dataDir, { event: 'check', pass: false });
  const events = readLog(dataDir);
  assert.deepEqual(events.map((e) => e.event), ['check', 'stop-nudge', 'check']);
  assert.match(events[0].at, /^\d{4}-\d\d-\d\dT/);
});

test('a log above 512 KiB keeps its newer half, on whole lines', (t) => {
  const dataDir = dataDirIn(t);
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, LOG), LONG_LOG);
  assert.ok(lstatSync(join(dataDir, LOG)).size > 512 * 1024);
  logEvent(dataDir, { event: 'check', n: 5000 });
  const kept = readLog(dataDir).map((e) => e.n);
  assert.deepEqual(kept, Array.from({ length: 2501 }, (_, i) => i + 2500), 'the newer half and the new event, nothing cut in two');
  assert.deepEqual([readdirSync(dataDir), lstatSync(join(dataDir, LOG)).mode & 0o777], [[LOG], 0o600], 'no temporary file is left, and the new log is private');
  logEvent(dataDir, { event: 'check', n: 5001 });
  assert.equal(readLog(dataDir).length, 2502, 'a log under the limit is only appended to');
});

test('what a killed check and 3.0.0 left goes once untouched for a day; nothing else does, and nothing through a link', (t) => {
  const dataDir = dataDirIn(t);
  const outside = tmp(t, 'lf-outside-');
  write(outside, { 'kept/file': 'precious\n', 'tmp-Kept12/index': 'x' });
  const leftovers = ['tmp-Kill3d', `${LOG}.123.tmp`, 'check.json', 'check.json.77.tmp', 'session-abc_1-X.json'];
  const others = [LOG, 'notes.txt', 'session-a b.json'];
  write(dataDir, Object.fromEntries([...leftovers, ...others].map((name) => [name.startsWith('tmp-') ? `${name}/index` : name, ''])));
  write(dataDir, { 'tmp-Kill3d/objects/ab/cdef': 'x', 'tmp-Fresh1/index': '', 'fresh.tmp': '', 'session-new.json': '{}' });
  symlinkSync(join(outside, 'kept'), join(dataDir, 'tmp-Kill3d', 'objects', 'pack'));
  symlinkSync(join(outside, 'kept'), join(dataDir, 'tmp-Link3d'));
  symlinkSync(join(outside, 'kept', 'file'), join(dataDir, 'session-link.json'));
  const old = (Date.now() - 25 * 3600 * 1000) / 1000;
  for (const name of [...leftovers, ...others]) utimesSync(join(dataDir, name), old, old);
  for (const name of ['tmp-Link3d', 'session-link.json']) lutimesSync(join(dataDir, name), old, old);
  pruneLeftovers(dataDir);
  assert.deepEqual(readdirSync(dataDir).sort(), ['fresh.tmp', LOG, 'notes.txt', 'session-a b.json', 'session-new.json', 'tmp-Fresh1'], 'fresh leftovers, the log and names 3.0.0 never wrote stay');
  assert.deepEqual(filesUnder(outside), [join(outside, 'kept', 'file'), join(outside, 'tmp-Kept12', 'index')], 'a link goes, never what it points to');

  const linkedDir = join(tmp(t, 'lf-store-'), 'landfall');
  symlinkSync(outside, linkedDir);
  utimesSync(join(outside, 'tmp-Kept12'), old, old);
  pruneLeftovers(linkedDir);
  assert.ok(existsSync(join(outside, 'tmp-Kept12', 'index')), 'a linked data directory is left alone');
  pruneLeftovers(join(dataDir, 'missing'));
});

test('a FIFO planted as the log stalls neither a write nor a read', (t) => {
  const dataDir = dataDirIn(t);
  mkdirSync(dataDir);
  execFileSync('mkfifo', [join(dataDir, LOG)]);
  // In a process of its own: the failure this guards against is a call that never returns.
  const script = `import { logEvent, readLog } from ${JSON.stringify(join(PLUGIN, 'lib', 'store.mjs'))}; logEvent(process.argv[1], { event: 'check' }); process.stdout.write(String(readLog(process.argv[1]).length));`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', script, dataDir], { encoding: 'utf8', timeout: 5000 });
  assert.deepEqual([out.status, out.signal, out.stdout], [0, null, '0']);
  assert.ok(lstatSync(join(dataDir, LOG)).isFIFO(), 'left as it was');
});
