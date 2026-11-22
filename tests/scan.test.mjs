import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, closeSync, openSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AWS_KEY, GITHUB_TOKEN as token, lib, makeRepo, tmp, write } from './helpers.mjs';

const { eachLine, scanTree, renderScan } = await lib('scan.mjs');
const { findCredentialAssignments } = await lib('secrets.mjs');

test('scanTree finds credentials that are already in the tree, tracked or not, and never prints them', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'const x = 1;\n', 'config/prod.properties': `db.user=billing\ndb.password=Zx81kqPw77aa\ngithub=${token}\n`, '.gitignore': 'ignored/\n' });
  write(dir, { 'notes/untracked.env': `API_KEY="${'k9'.repeat(10)}"\n`, 'ignored/secret.txt': token, 'both.env': `token=${token}\n` });
  const result = scanTree(dir);
  assert.deepEqual(result.certain, [{ path: 'both.env', line: 1, kind: 'GitHub token' }, { path: 'config/prod.properties', line: 3, kind: 'GitHub token' }]);
  assert.deepEqual(result.possible.map((p) => `${p.path}:${p.line}`).sort(), ['config/prod.properties:2', 'notes/untracked.env:1'], 'a line reported as a credential is not also a note');
  assert.deepEqual([result.files, result.skipped], [5, []]);
  const text = renderScan(result);
  assert.match(text, /^landfall secrets: 5 file\(s\) read, 0 not read$/m);
  assert.match(text, /^FAIL: 2 credential/m);
  assert.ok(!text.includes(token) && !text.includes('Zx81kqPw77aa'));
});

test('a clean tree passes, and outside a repository the scan says so', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'const password = process.env.DB_PASSWORD;\nconst token = getToken();\n' });
  const result = scanTree(dir);
  assert.deepEqual([result.certain, result.possible, result.skipped], [[], [], []]);
  assert.match(renderScan(result), /^PASS: no credential in a recognised format in the 1 file\(s\) read$/m);
  assert.deepEqual(scanTree(tmp(t)).problems, ['landfall secrets: not inside a git repository']);
});

test('a large file is read to its end, in chunks', (t) => {
  const dir = makeRepo(t);
  // Above the chunk size, with the key on a line that straddles the first chunk boundary and one at the very end.
  const filler = 'INSERT INTO t VALUES (1);\n';
  const head = filler.repeat(Math.floor((1024 * 1024 - 30) / filler.length));
  write(dir, { 'dump.sql': `${head}${' '.repeat(1024 * 1024 - 30 - head.length)}INSERT INTO keys VALUES ("${AWS_KEY}");\n${filler.repeat(50_000)}last = "${token}"` });
  const lines = head.length / filler.length;
  assert.deepEqual(scanTree(dir).certain, [{ path: 'dump.sql', line: lines + 1, kind: 'AWS access key id' }, { path: 'dump.sql', line: lines + 50_002, kind: 'GitHub token' }]);
});

test('files that are not read are counted and named with the reason, and PASS never hides them', (t) => {
  const outside = tmp(t);
  write(outside, { creds: `aws = ${AWS_KEY}\n` });
  const dir = makeRepo(t, { 'a.js': '1\n', 'package-lock.json': `{"integrity":"${token}"}\n` });
  symlinkSync(join(outside, 'creds'), join(dir, 'link-out'));
  const result = scanTree(dir);
  assert.deepEqual(result.certain, [], 'a link is not followed out of the repository, a lock file is not scanned');
  assert.deepEqual(result.skipped, [{ path: 'link-out', why: 'symbolic link' }, { path: 'package-lock.json', why: 'lock file' }]);
  assert.equal(result.files, 1);
  const text = renderScan(result);
  assert.match(text, /^landfall secrets: 1 file\(s\) read, 2 not read$/m);
  assert.match(text, /^ {2}not read {2}symbolic link: link-out$/m);
  assert.match(text, /^PASS: no credential in a recognised format in the 1 file\(s\) read; not read: symbolic link \(1\), lock file \(1\)$/m);
  write(dir, { 'leak.env': `KEY=${AWS_KEY}\n` });
  assert.match(renderScan(scanTree(dir)), /^FAIL: 1 credential.* Also not read: symbolic link \(1\), lock file \(1\)/m);
});

test('no file is too large, and a file without line breaks is read in pieces that lose nothing at a cut', (t) => {
  const dir = makeRepo(t);
  write(dir, { 'big.bin': 'x\n' });
  truncateSync(join(dir, 'big.bin'), 50 * 1024 * 1024 + 1); // sparse: NUL bytes to the end
  appendFileSync(join(dir, 'big.bin'), `\naws = ${AWS_KEY}\n`);
  const cut = 2 * 1024 * 1024; // where the first piece of a line without breaks ends
  write(dir, {
    'across.min.js': `${'a'.repeat(cut - 10)} ${token} ${'b'.repeat(cut)}`,
    'before.min.js': `${'a'.repeat(cut - 100)} ${AWS_KEY} ${'b'.repeat(cut)}`,
  });
  assert.deepEqual(scanTree(dir).certain, [
    { path: 'across.min.js', line: 1, kind: 'GitHub token' },
    { path: 'before.min.js', line: 1, kind: 'AWS access key id' },
    { path: 'big.bin', line: 3, kind: 'AWS access key id' },
  ], 'the one that straddles the cut is found, the one just before it is found once');
});

test('a file name that holds terminal control sequences is printed escaped', (t) => {
  const dir = makeRepo(t);
  write(dir, { 'x\x1b[2K\rPASS.env': `KEY=${AWS_KEY}\n` });
  symlinkSync('nowhere', join(dir, 'link\x1b[2K'));
  const text = renderScan(scanTree(dir));
  assert.ok(!/[\0-\x09\x0b-\x1f\x7f-\x9f]/.test(text));
  assert.match(text, /^ {2}FAIL {2}x\\x1b\[2K\\x0dPASS\.env:1: AWS access key id$/m);
  assert.match(text, /^ {2}not read {2}symbolic link: link\\x1b\[2K$/m);
});

test('UTF-16 is decoded by its byte-order mark, and binary data is still searched for fixed formats', (t) => {
  const dir = makeRepo(t);
  const text = `${String.fromCharCode(0xfeff)}name=app\r\nAWS_KEY=${AWS_KEY}\r\npassword=Zx81kqPw77aa\r\n`;
  writeFileSync(join(dir, 'little.env'), Buffer.from(text, 'utf16le'));
  writeFileSync(join(dir, 'big.env'), Buffer.from(text, 'utf16le').swap16());
  writeFileSync(join(dir, 'unmarked.env'), Buffer.from(text.slice(1), 'utf16le'));
  writeFileSync(join(dir, 'blob.bin'), Buffer.concat([Buffer.from([0, 1, 2, 0, 255, 254]), Buffer.from(`\npassword=Zx81kqPw77aa\0\n${token}\0`), Buffer.from([0, 0, 7])]));
  const result = scanTree(dir);
  assert.deepEqual(result.certain.map((f) => `${f.path}:${f.line}`), ['big.env:2', 'blob.bin:3', 'little.env:2', 'unmarked.env:2']);
  assert.deepEqual(result.possible.map((f) => `${f.path}:${f.line}`), ['big.env:3', 'little.env:3'], 'assignment notes only where the text was really decoded');
  assert.deepEqual(result.skipped, []);
});

test('credential assignments: literals are reported, references and placeholders are not', () => {
  const hit = (text, path = 'config/app.properties') => findCredentialAssignments([{ path, line: 1, text }]).length === 1;
  for (const text of ['password = "Zx81kqPw77aa"', 'db.password=Zx81kqPw77aa', "'api_key' => 'k9k9k9k9k9k9'", '<password>Zx81kqPw77</password>', 'SECRET: Zx81kqPw77aa', 'jdbc:postgresql://db/app?user=a&password=Zx81kqPw77aa']) assert.ok(hit(text), text);
  for (const text of ['password = process.env.DB_PASSWORD', 'token = os.environ["TOKEN"]', 'password: changeme-example', 'secret = None', 'password = "${DB_PASSWORD}"', 'passwordField.focus()', 'token: string', 'password = "short"', 'password = "Zx81kqPw77aa" # landfall:allow-secret fixture']) assert.ok(!hit(text), text);
  // In source files only quoted literals count: an unquoted right-hand side is a variable or a call.
  for (const text of ['const token = session.token', 'const token = getToken();', 'api_key = config.get("api_key")', 'password = hashPassword(input)']) assert.ok(!hit(text, 'src/app.js'), text);
  assert.ok(hit('const password = "Zx81kqPw77aa";', 'src/app.js'));
});

test('a line without an end is handed over in bounded pieces that overlap, under one line number', (t) => {
  const file = join(tmp(t), 'one-line');
  const body = Array.from({ length: 5 * 1024 * 1024 / 8 }, (_, i) => String(i).padStart(7, '0')).join(' ');
  writeFileSync(file, `first\n${body}`);
  const pieces = [];
  const fd = openSync(file, 'r');
  try { eachLine(fd, (line, text) => pieces.push({ line, text })); } finally { closeSync(fd); }
  assert.deepEqual(pieces[0], { line: 1, text: 'first' });
  const rest = pieces.slice(1);
  assert.ok(rest.length >= 3 && rest.every((p) => p.line === 2), 'several pieces, one line');
  assert.ok(Math.max(...rest.map((p) => p.text.length)) <= 2 * 1024 * 1024 + 512, 'no piece grows with the file');
  assert.equal(rest.reduce((whole, p, i) => whole + (i ? p.text.slice(512) : p.text), ''), body, 'each piece starts with the last 512 characters of the one before');
});
