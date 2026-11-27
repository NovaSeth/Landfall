import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PLUGIN, lib, tmp, write } from './helpers.mjs';

const { logEvent, pruneSessions, readJson, readLog, receiptFile, sessionFile, writeJson } = await lib('store.mjs');

const dataDirIn = (t) => join(tmp(t, 'lf-store-'), 'landfall');
const LOG = 'log.jsonl';

test('a session id from stdin cannot name a file outside the data directory', (t) => {
  const dataDir = dataDirIn(t);
  for (const id of ['../../x', '/etc/passwd', '..', 'a/b', 'a\\b', '.', 'x'.repeat(500), 'ok-1_A', '']) {
    const file = sessionFile(dataDir, id);
    assert.equal(dirname(file), dataDir, id);
    assert.match(file.slice(dataDir.length + 1), /^session-[A-Za-z0-9_-]{0,80}\.json$/, id);
  }
  assert.equal(receiptFile(dataDir), join(dataDir, 'check.json'));
});

test('writeJson then readJson round-trips a plain object, and a read tolerates anything else', (t) => {
  const dataDir = dataDirIn(t);
  const file = receiptFile(dataDir);
  assert.equal(readJson(file), null, 'no directory yet');
  writeJson(file, { state: 'abc', pass: true });
  assert.deepEqual(readJson(file), { state: 'abc', pass: true });
  assert.equal(lstatSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dataDir), ['check.json'], 'no temporary file is left');
  for (const broken of ['', 'not json', 'null', '[1]', '"text"', '7', `{"state":"${'x'.repeat(70_000)}"}`]) {
    writeFileSync(file, broken);
    assert.equal(readJson(file), null, broken.slice(0, 20));
  }
});

test('nothing is read or written through a symbolic link: not the state files, not the log, not the directory', (t) => {
  const outside = tmp(t, 'lf-outside-');
  write(outside, { 'target.json': '{"state":"planted"}\n', 'target.log': '' });
  const dataDir = dataDirIn(t);
  mkdirSync(dataDir);

  symlinkSync(join(outside, 'target.json'), receiptFile(dataDir));
  assert.equal(readJson(receiptFile(dataDir)), null, 'a linked state file is not read');
  writeJson(receiptFile(dataDir), { state: 'mine' });
  assert.equal(readFileSync(join(outside, 'target.json'), 'utf8'), '{"state":"planted"}\n', 'a write replaces the link, it does not follow it');
  assert.deepEqual(readJson(receiptFile(dataDir)), { state: 'mine' });

  symlinkSync(join(outside, 'target.json'), `${receiptFile(dataDir)}.${process.pid}.tmp`);
  writeJson(receiptFile(dataDir), { state: 'again' });
  assert.equal(readFileSync(join(outside, 'target.json'), 'utf8'), '{"state":"planted"}\n', 'a link left at the temporary name is not written through');

  symlinkSync(join(outside, 'target.log'), join(dataDir, LOG));
  logEvent(dataDir, { event: 'check', pass: true });
  assert.equal(readFileSync(join(outside, 'target.log'), 'utf8'), '', 'the log is not appended through a link');
  assert.deepEqual(readLog(dataDir), []);

  const linkedDir = join(tmp(t, 'lf-store-'), 'landfall');
  symlinkSync(outside, linkedDir);
  assert.throws(() => writeJson(join(linkedDir, 'check.json'), { state: 'x' }), /is not a directory/);
  logEvent(linkedDir, { event: 'check' });
  assert.equal(readJson(join(linkedDir, 'target.json')), null);
  assert.deepEqual(readdirSync(outside).sort(), ['target.json', 'target.log'], 'a linked data directory is refused');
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
  const entry = (i) => `${JSON.stringify({ at: 'x', event: 'check', n: i, pad: 'p'.repeat(80) })}\n`;
  writeFileSync(join(dataDir, LOG), Array.from({ length: 5000 }, (_, i) => entry(i)).join(''));
  assert.ok(lstatSync(join(dataDir, LOG)).size > 512 * 1024);
  logEvent(dataDir, { event: 'check', n: 5000 });
  const kept = readLog(dataDir).map((e) => e.n);
  assert.deepEqual(kept, Array.from({ length: 2501 }, (_, i) => i + 2500), 'the newer half and the new event, nothing cut in two');
  logEvent(dataDir, { event: 'check', n: 5001 });
  assert.equal(readLog(dataDir).length, 2502, 'a log under the limit is only appended to');
});

test('pruning removes session records and temporary files older than two weeks, and nothing else', (t) => {
  const dataDir = dataDirIn(t);
  const now = Date.now();
  const old = (now - 15 * 24 * 3600 * 1000) / 1000;
  write(dataDir, { 'session-old.json': '{}', 'session-new.json': '{}', 'check.json.123.tmp': '', 'tmp-AbC123/objects/ab/cdef': 'x', 'tmp-fresh0/index': '', 'check.json': '{}', [LOG]: '', 'fresh.tmp': '' });
  for (const name of ['session-old.json', 'check.json.123.tmp', 'tmp-AbC123', 'check.json', LOG]) utimesSync(join(dataDir, name), old, old);
  pruneSessions(dataDir, now);
  assert.deepEqual(readdirSync(dataDir).sort(), ['check.json', 'fresh.tmp', LOG, 'session-new.json', 'tmp-fresh0']);
  pruneSessions(join(dataDir, 'missing'), now);
  assert.ok(existsSync(dataDir));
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
