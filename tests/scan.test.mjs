import test from 'node:test';
import assert from 'node:assert/strict';
import { lib, makeRepo, write } from './helpers.mjs';

const { scanTree, renderScan } = await lib('scan.mjs');
const { findCredentialAssignments } = await lib('secrets.mjs');

const token = `ghp_${'a1B2'.repeat(9)}`; // assembled at run time: no credential-shaped literal in this repository

test('scanTree finds credentials that are already in the tree, tracked or not, and never prints them', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'const x = 1;\n', 'config/prod.properties': `db.user=billing\ndb.password=Zx81kqPw77aa\ngithub=${token}\n`, '.gitignore': 'ignored/\n' });
  write(dir, { 'notes/untracked.env': `API_KEY="${'k9'.repeat(10)}"\n`, 'ignored/secret.txt': token, 'img.bin': 'a\0b' });
  const result = scanTree(dir);
  assert.deepEqual(result.certain, [{ path: 'config/prod.properties', line: 3, kind: 'GitHub token' }]);
  assert.deepEqual(result.possible.map((p) => `${p.path}:${p.line}`).sort(), ['config/prod.properties:2', 'notes/untracked.env:1']);
  const text = renderScan(result);
  assert.match(text, /^FAIL: 1 credential/m);
  assert.ok(!text.includes(token) && !text.includes('Zx81kqPw77aa'));
});

test('a clean tree passes, and outside a repository the scan says so', (t) => {
  const dir = makeRepo(t, { 'src/app.js': 'const password = process.env.DB_PASSWORD;\nconst token = getToken();\n' });
  const result = scanTree(dir);
  assert.deepEqual([result.certain, result.possible], [[], []]);
  assert.match(renderScan(result), /^PASS: no credential in a recognised format$/m);
  assert.ok(scanTree('/').usage);
});

test('credential assignments: literals are reported, references and placeholders are not', () => {
  const hit = (text, path = 'config/app.properties') => findCredentialAssignments([{ path, line: 1, text }]).length === 1;
  for (const text of ['password = "Zx81kqPw77aa"', 'db.password=Zx81kqPw77aa', "'api_key' => 'k9k9k9k9k9k9'", '<password>Zx81kqPw77</password>', 'SECRET: Zx81kqPw77aa', 'jdbc:postgresql://db/app?user=a&password=Zx81kqPw77aa']) assert.ok(hit(text), text);
  for (const text of ['password = process.env.DB_PASSWORD', 'token = os.environ["TOKEN"]', 'password: changeme-example', 'secret = None', 'password = "${DB_PASSWORD}"', 'passwordField.focus()', 'token: string', 'password = "short"']) assert.ok(!hit(text), text);
  // In source files only quoted literals count: an unquoted right-hand side is a variable or a call.
  for (const text of ['const token = session.token', 'const token = getToken();', 'api_key = config.get("api_key")', 'password = hashPassword(input)']) assert.ok(!hit(text, 'src/app.js'), text);
  assert.ok(hit('const password = "Zx81kqPw77aa";', 'src/app.js'));
});
