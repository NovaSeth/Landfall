import test from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './helpers.mjs';

const { inspect } = await lib('hygiene.mjs');
const { findSecrets } = await lib('secrets.mjs');
const { isCode, isDoc, isTest } = await lib('paths.mjs');

const line = (path, text, n = 1) => ({ path, line: n, text });
const rulesOf = (input) => inspect({ changes: [], added: [], removed: [], ...input }).map((f) => `${f.level}:${f.rule}`);
const M = (path) => ({ status: 'M', path });

// Every rule is shown a planted violation it must catch and a clean sample it must leave alone.
const PLANTED = [
  ['fail:conflict-marker', { changes: [M('src/a.js')], added: [line('src/a.js', '<<<<<<< HEAD')] }, { changes: [M('README.md')], added: [line('README.md', '=======')] }],
  ['fail:focused-test', { changes: [M('test/a.test.js')], added: [line('test/a.test.js', "test.only('x', () => {})")] }, { changes: [M('src/a.js')], added: [line('src/a.js', 'const only = list.only(1);')] }],
  ['warn:skipped-test', { changes: [M('test/a.test.js')], added: [line('test/a.test.js', "it.skip('x', () => {})")] }, { changes: [M('src/a.js')], added: [line('src/a.js', 'queue.skip(3);')] }],
  ['warn:skipped-test', { changes: [M('tests/test_a.py')], added: [line('tests/test_a.py', '@pytest.mark.skip(reason="later")')] }, { changes: [M('tests/test_a.py')], added: [line('tests/test_a.py', 'def test_skips_blank_lines():')] }],
  ['warn:skipped-test', { changes: [M('src/test/java/ATest.java')], added: [line('src/test/java/ATest.java', '    @Disabled')] }, { changes: [M('src/test/java/ATest.java')], added: [line('src/test/java/ATest.java', '    @Test')] }],
  ['warn:deleted-test', { changes: [{ status: 'D', path: 'test/a.test.js' }] }, { changes: [{ status: 'D', path: 'src/old.js' }] }],
  ['warn:lost-assertions', { changes: [M('test/a.test.js')], removed: [{ path: 'test/a.test.js', text: 'assert.equal(a, 1);' }, { path: 'test/a.test.js', text: 'assert.equal(b, 2);' }], added: [line('test/a.test.js', 'assert.ok(true);')] }, { changes: [M('test/a.test.js')], removed: [{ path: 'test/a.test.js', text: 'assert.equal(a, 1);' }], added: [line('test/a.test.js', 'assert.equal(a, 2);')] }],
  ['warn:untested-change', { changes: [M('src/a.js')], added: [line('src/a.js', 'x();')] }, { changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', 'x();')] }],
  ['warn:debug-leftover', { changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', '  debugger;')] }, { changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', 'const debuggerPort = 9229;')] }],
  ['warn:debug-leftover', { changes: [M('src/a.php'), M('tests/ATest.php')], added: [line('src/a.php', 'var_dump($invoice);')] }, { changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', 'console.log(dump(value));')] }],
  ['warn:todo', { changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', '// TODO handle negative totals')] }, { changes: [M('docs/plan.md')], added: [line('docs/plan.md', 'TODO next quarter')] }],
  ['warn:new-dependency', { changes: [M('package.json')], added: [line('package.json', '    "left-pad": "^1.3.0",')] }, { changes: [M('package.json')], added: [line('package.json', '  "version": "1.2.3",')] }],
  ['warn:new-dependency', { changes: [M('requirements.txt')], added: [line('requirements.txt', 'requests==2.32.0')] }, { changes: [M('requirements.txt')], added: [line('requirements.txt', '# pinned for CI')] }],
  ['warn:new-document', { changes: [M('src/a.js'), M('test/a.test.js'), { status: 'A', path: 'IMPLEMENTATION_SUMMARY.md' }] }, { changes: [M('src/a.js'), M('test/a.test.js'), { status: 'A', path: 'docs/usage.md' }] }],
  ['warn:large-change', { changes: [M('src/a.js'), M('test/a.test.js')], added: Array.from({ length: 401 }, (_, i) => line('src/a.js', `x(${i});`, i + 1)) }, { changes: [M('src/a.js'), M('test/a.test.js')], added: Array.from({ length: 40 }, (_, i) => line('src/a.js', `x(${i});`, i + 1)) }],
];

for (const [rule, violation, clean] of PLANTED) {
  test(`${rule} fires on a planted violation and not on a clean sample`, () => {
    assert.ok(rulesOf(violation).includes(rule), `expected ${rule} in ${JSON.stringify(rulesOf(violation))}`);
    assert.ok(!rulesOf(clean).includes(rule), `unexpected ${rule} in the clean sample`);
  });
}

test('a clean, tested change produces no findings', () => {
  assert.deepEqual(rulesOf({ changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', 'return a + b;'), line('test/a.test.js', 'assert.equal(sum(1, 2), 3);')] }), []);
});

test('a flood of one finding is capped and counted', () => {
  const added = Array.from({ length: 12 }, (_, i) => line('src/a.js', '// TODO', i + 1));
  const findings = inspect({ changes: [M('src/a.js'), M('test/a.test.js')], added, removed: [] }).filter((f) => f.rule === 'todo');
  assert.equal(findings.length, 6);
  assert.match(findings.at(-1).message, /7 more/);
});

// Secrets are assembled at run time so that no credential-shaped literal sits in this repository.
const fake = {
  github: `ghp_${'a1B2'.repeat(9)}`,
  aws: `AKIA${'Q7'.repeat(8)}`,
  slack: `xoxb-${'8271946350'}-${'aKqZrTpLmN'}`,
  stripe: `sk_live_${'9aZ'.repeat(8)}`,
  anthropic: `sk-ant-${'api03-'}${'Zx9'.repeat(10)}`,
  key: `-----BEGIN ${'RSA '}PRIVATE KEY-----`,
  db: `postgres://billing:${'s3cr3tPass'}@db.internal:5432/app`,
};

test('findSecrets recognises fixed-format credentials and never echoes them', () => {
  for (const [kind, value] of Object.entries(fake)) {
    const found = findSecrets([line('config/prod.js', `const v = "${value}";`, 7)]);
    assert.equal(found.length, 1, kind);
    assert.deepEqual(Object.keys(found[0]).sort(), ['kind', 'line', 'path']);
    assert.ok(!JSON.stringify(found).includes(value));
  }
});

test('findSecrets leaves placeholders, references and marked lines alone', () => {
  const benign = [
    'const token = process.env.GITHUB_TOKEN;',
    'DATABASE_URL=postgres://user:${DB_PASSWORD}@localhost/app',
    'DATABASE_URL=postgres://user:<password>@localhost/app',
    'aws_access_key_id = AKIAIOSFODNN7EXAMPLE',
    `const example = "${fake.github}"; // landfall:allow-secret test fixture`,
    'const sk = "sk_test_4eC39HqLyjWDarjtT1zdp7dc";',
    'password: "hunter2"',
    'const hash = "5f4dcc3b5aa765d61d8327deb882cf99";',
  ];
  assert.deepEqual(findSecrets(benign.map((text, i) => line('a.js', text, i + 1))), []);
});

test('a secret in the diff fails the inspection', () => {
  assert.ok(rulesOf({ changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', `const t = "${fake.github}";`)] }).includes('fail:secret'));
});

test('path classification', () => {
  for (const p of ['test/a.test.js', 'src/__tests__/a.js', 'tests/test_app.py', 'pkg/app_test.go', 'src/test/java/AppTest.java', 'spec/models/user_spec.rb', 'tests/InvoiceTest.php']) assert.ok(isTest(p), p);
  for (const p of ['src/contest.js', 'src/latest.py', 'src/app.js']) assert.ok(!isTest(p), p);
  for (const p of ['README.md', 'docs/guide.rst', 'LICENSE', 'CHANGELOG.md']) assert.ok(isDoc(p), p);
  assert.ok(isDoc('handbook/intro.html', ['handbook/']));
  assert.ok(isCode('src/app.ts') && !isCode('test/app.test.ts') && !isCode('README.md'));
});
