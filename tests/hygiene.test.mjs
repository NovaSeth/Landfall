import test from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './helpers.mjs';

const { inspect } = await lib('hygiene.mjs');
const { findSecrets } = await lib('secrets.mjs');
const { isCode, isDoc, isLock, isManifest, isTest } = await lib('paths.mjs');

const line = (path, text, n = 1) => ({ path, line: n, text });
const rulesOf = (input) => inspect({ changes: [], added: [], removed: [], ...input }).map((f) => `${f.level}:${f.rule}`);
const M = (path) => ({ status: 'M', path });
const tested = (path, text) => ({ changes: [M(path), M('test/a.test.js')], added: [line(path, text)] });
const inTest = (path, text) => ({ changes: [M(path)], added: [line(path, text)] });

// Every rule, and every alternative inside a rule, is shown a planted violation it must catch and a clean sample it must leave alone.
const PLANTED = [
  ['fail:conflict-marker', tested('src/a.js', '<<<<<<< HEAD'), inTest('README.md', '=======')],
  ['fail:conflict-marker', tested('src/a.js', '>>>>>>> feature'), tested('src/a.js', 'x >>>>>>> y')],
  ['fail:focused-test', inTest('test/a.test.js', `test${'.only'}('x', () => {})`), tested('src/a.js', 'const only = list.only(1);')],
  ['fail:focused-test', inTest('spec/a.spec.js', `f${'describe'}('x', () => {})`), inTest('spec/a.spec.js', "describe('x', () => {})")],
  ['fail:focused-test', inTest('spec/a.spec.js', `  f${'it'}('x', () => {})`), inTest('spec/a.spec.js', "  outfit('x')")],
  ['warn:skipped-test', inTest('test/a.test.js', "it.skip('x', () => {})"), tested('src/a.js', 'queue.skip(3);')],
  ['warn:skipped-test', inTest('test/a.test.js', "xit('x', () => {})"), inTest('test/a.test.js', "exit('x')")],
  ['warn:skipped-test', inTest('test/a.test.js', "test('x', { skip: true }, () => {})"), inTest('test/a.test.js', "test('x', { only: false }, () => {})")],
  ['warn:skipped-test', inTest('tests/test_a.py', '@pytest.mark.skip(reason="later")'), inTest('tests/test_a.py', 'def test_skips_blank_lines():')],
  ['warn:skipped-test', inTest('tests/test_a.py', '@unittest.skip("later")'), inTest('tests/test_a.py', 'import unittest')],
  ['warn:skipped-test', inTest('src/test/java/ATest.java', '    @Disabled'), inTest('src/test/java/ATest.java', '    @Test')],
  ['warn:skipped-test', inTest('pkg/a_test.go', '\tt.Skip("later")'), inTest('pkg/a_test.go', '\tt.Run("x", f)')],
  ['warn:skipped-test', inTest('tests/ATest.php', '$this->markTestSkipped("later");'), inTest('tests/ATest.php', '$this->assertTrue(true);')],
  ['warn:skipped-test', inTest('tests/a.rs', '#[ignore]'), inTest('tests/a.rs', '#[test]')],
  ['warn:skipped-test', inTest('spec/a_spec.rb', '  pending "later"'), inTest('spec/a_spec.rb', '  expect(x).to eq 1')],
  ['warn:deleted-test', { changes: [{ status: 'D', path: 'test/a.test.js' }] }, { changes: [{ status: 'D', path: 'src/old.js' }] }],
  ['warn:lost-assertions', { changes: [M('test/a.test.js')], removed: [{ path: 'test/a.test.js', text: 'assert.equal(a, 1);' }, { path: 'test/a.test.js', text: 'assert.equal(b, 2);' }], added: [line('test/a.test.js', 'assert.ok(true);')] }, { changes: [M('test/a.test.js')], removed: [{ path: 'test/a.test.js', text: 'assert.equal(a, 1);' }], added: [line('test/a.test.js', 'assert.equal(a, 2);')] }],
  ['warn:untested-change', { changes: [M('src/a.js')], added: [line('src/a.js', 'x();')] }, tested('src/a.js', 'x();')],
  ['warn:untested-change', { changes: [M('src/a.js')] }, { changes: [{ status: 'D', path: 'src/old.js' }] }],
  ['warn:debug-leftover', tested('src/a.js', '  debugger;'), tested('src/a.js', 'const debuggerPort = 9229;')],
  ['warn:debug-leftover', tested('src/a.py', '    import pdb; pdb.set_trace()'), tested('src/a.py', '    trace = pdb_enabled')],
  ['warn:debug-leftover', tested('src/a.py', '    breakpoint()'), tested('src/a.py', '    set_breakpoint(line)')],
  ['warn:debug-leftover', tested('src/a.rb', '  binding.pry'), tested('src/a.rb', '  binding.local_variables')],
  ['warn:debug-leftover', tested('src/a.rb', '  byebug'), tested('src/a.rb', '  goodbye')],
  ['warn:debug-leftover', tested('src/a.php', 'var_dump($invoice);'), tested('src/a.js', 'console.log(dump(value));')],
  ['warn:todo', tested('src/a.js', '// TODO handle negative totals'), inTest('docs/plan.md', 'TODO next quarter')],
  ['warn:todo', inTest('test/a.test.js', '// FIXME flaky'), inTest('test/a.test.js', '// fixme is not a marker in lower case')],
  ['warn:new-dependency', tested('package.json', '    "left-pad": "^1.3.0",'), tested('package.json', '  "version": "1.2.3",')],
  ['warn:new-dependency', tested('composer.json', '        "monolog/monolog": "^3.0",'), tested('composer.json', '    "php": "^8.2",')],
  ['warn:new-dependency', tested('requirements.txt', 'requests==2.32.0'), tested('requirements.txt', '# pinned for CI')],
  ['warn:new-dependency', tested('go.mod', '\tgithub.com/pkg/errors v0.9.1'), tested('go.mod', 'go 1.22')],
  ['warn:new-dependency', tested('go.mod', 'require golang.org/x/text v0.14.0'), tested('go.mod', 'module example.org/app')],
  ['warn:manifest-changed', { changes: [M('Cargo.toml'), M('src/a.rs'), M('tests/a.rs')] }, { changes: [{ status: 'A', path: 'Cargo.toml' }, M('src/a.rs'), M('tests/a.rs')] }],
  ['warn:new-document', { changes: [M('src/a.js'), M('test/a.test.js'), { status: 'A', path: 'IMPLEMENTATION_SUMMARY.md' }] }, { changes: [M('src/a.js'), M('test/a.test.js'), { status: 'A', path: 'docs/usage.md' }] }],
  ['warn:large-change', { changes: [M('src/a.js'), M('test/a.test.js')], added: Array.from({ length: 401 }, (_, i) => line('src/a.js', `x(${i});`, i + 1)) }, { changes: [M('src/a.js'), M('test/a.test.js')], added: Array.from({ length: 40 }, (_, i) => line('src/a.js', `x(${i});`, i + 1)) }],
];

for (const [rule, violation, clean] of PLANTED) {
  test(`${rule} fires on ${JSON.stringify((violation.added ?? violation.changes)[0]).slice(0, 90)} and not on a clean sample`, () => {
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

// Secrets are assembled at run time so that no credential-shaped literal sits in this repository. One per pattern, and
// one per alternative inside a pattern.
const upper = 'Q7RZ'.repeat(9);
const mixed = 'a1B2'.repeat(16);
const dbUrl = (scheme) => `${scheme}://billing:${'s3cr3tPass'}@db.internal:5432/app`;
const FAKE = {
  'private key': [`-----BEGIN ${'RSA '}PRIVATE KEY-----`, `-----BEGIN ${''}PRIVATE KEY-----`, `-----BEGIN ${'OPENSSH '}PRIVATE KEY-----`, `-----BEGIN ${'PGP '}PRIVATE KEY BLOCK-----`],
  'AWS access key id': [`AKIA${upper.slice(0, 16)}`, `ASIA${upper.slice(0, 16)}`],
  'GitHub token': [`ghp_${mixed.slice(0, 36)}`, `ghs_${mixed.slice(0, 36)}`, `github_pat_${mixed.slice(0, 60)}`],
  'GitLab token': [`glpat-${mixed.slice(0, 20)}`],
  'Slack token': [`xoxb-${'8271946350'}-${'aKqZrTpLmN'}`, `xoxp-${'8271946350'}-${'aKqZrTpLmN'}`],
  'Slack webhook': [`https://hooks.slack.com/services/T${upper.slice(0, 8)}/B${upper.slice(0, 8)}/${mixed.slice(0, 24)}`],
  'Stripe live key': [`sk_live_${mixed.slice(0, 24)}`, `rk_live_${mixed.slice(0, 24)}`],
  'Google API key': [`AIza${mixed.slice(0, 35)}`],
  'Anthropic API key': [`sk-ant-${'api03-'}${mixed.slice(0, 30)}`],
  'OpenAI API key': [`sk-proj-${mixed.slice(0, 32)}`, `sk-svcacct-${mixed.slice(0, 32)}`],
  'npm token': [`npm_${mixed.slice(0, 36)}`],
  'SendGrid API key': [`SG.${mixed.slice(0, 22)}.${mixed.slice(0, 43)}`],
  'Twilio API key': [`SK${'0a1b2c3d'.repeat(4)}`],
  'database URL with password': ['postgres', 'postgresql', 'mysql', 'mariadb', 'mongodb', 'mongodb+srv', 'redis', 'amqp', 'amqps'].map(dbUrl),
};

for (const [kind, values] of Object.entries(FAKE)) {
  test(`findSecrets recognises a planted ${kind} and never echoes it`, () => {
    for (const value of values) {
      const found = findSecrets([line('config/prod.js', `const v = "${value}";`, 7)]);
      assert.deepEqual(found, [{ path: 'config/prod.js', line: 7, kind }], value.slice(0, 12));
      assert.ok(!JSON.stringify(found).includes(value));
    }
  });
}

test('findSecrets leaves placeholders, references and marked lines alone', () => {
  const benign = [
    'const token = process.env.GITHUB_TOKEN;',
    'DATABASE_URL=postgres://user:${DB_PASSWORD}@localhost/app',
    'DATABASE_URL=postgres://user:<password>@localhost/app',
    'DATABASE_URL=postgres://user:changeme@localhost/app',
    'aws_access_key_id = AKIAIOSFODNN7EXAMPLE',
    `const example = "${FAKE['GitHub token'][0]}"; // landfall:allow-secret test fixture`,
    'const sk = "sk_test_4eC39HqLyjWDarjtT1zdp7dc";',
    'password: "hunter2"',
    'const hash = "5f4dcc3b5aa765d61d8327deb882cf99";',
  ];
  assert.deepEqual(findSecrets(benign.map((text, i) => line('a.js', text, i + 1))), []);
});

test('the placeholder filter looks at the credential only, and every match on a line is examined', () => {
  const password = 'Zx81kqPw77aaQ';
  for (const url of [`postgres://admin:${password}@10.0.0.5:5432/sample_app`, `postgres://admin:${password}@db.example.internal/orders`, `postgres://admin:${password}@10.0.0.5/orders?application_name=your_app`, `mysql://dummy:${password}@10.0.0.5/orders`]) {
    assert.equal(findSecrets([line('.env', `URL=${url}`)]).length, 1, url.replace(password, '...'));
  }
  const real = FAKE['AWS access key id'][0];
  assert.deepEqual(findSecrets([line('a.js', `keys = ["AKIA1234567890ABCDEF", "${real}"]`)]), [{ path: 'a.js', line: 1, kind: 'AWS access key id' }]);
  assert.deepEqual(findSecrets([line('a.js', `keys = ["AKIAIOSFODNN7EXAMPLE", "${FAKE['GitLab token'][0]}"]`)]), [{ path: 'a.js', line: 1, kind: 'GitLab token' }]);
});

test('a database URL is a secret only with a server it can open and a password that is not a stock word', () => {
  const password = 'Zx81kqPw77aaQ';
  const harmless = ['postgres://user:password@db.example.com:5432/app', 'mysql://root:secret@example.org/x', `redis://user:${password}@example.com`,
    `postgres://app:${password}@localhost:5432/dev`, `postgres://app:${password}@127.0.0.1/dev`, `mongodb://app:${password}@db.test/dev`, `amqp://app:${password}@[::1]:5672`,
    'postgres://postgres:postgres@db:5432/app', 'postgres://app:password123@10.0.0.5/app', 'mysql://root:changeit@10.0.0.5/app'];
  assert.deepEqual(findSecrets(harmless.map((url, i) => line('README.md', `URL=${url}`, i + 1))), []);
  const real = [`postgres://app:${password}@db.internal.corp:5432/app`, `postgres://app:${password}@10.0.0.5/app?owner=me@example.com`, `postgres://app:${password}@example.com.evil.io/app`,
    `postgres://app:${password}@notexample.com/app`, `postgres://app:${password}@localhost.evil.io/app`, `postgres://app:${'secret'}Xy7Kq@10.0.0.5/app`];
  for (const url of real) assert.equal(findSecrets([line('.env', `URL=${url}`)]).length, 1, url.replace(password, '...'));
});

test('a secret in the diff fails the inspection, but not one in a lock file', () => {
  const text = `const t = "${FAKE['GitHub token'][0]}";`;
  assert.ok(rulesOf({ changes: [M('src/a.js'), M('test/a.test.js')], added: [line('src/a.js', text)] }).includes('fail:secret'));
  for (const lock of ['package-lock.json', 'api/go.sum', 'Cargo.lock']) assert.deepEqual(rulesOf({ changes: [M(lock)], added: [line(lock, text)] }), [], lock);
});

test('a line longer than 4,000 characters is still scanned for credentials and skipped by the other rules', () => {
  const long = `${'x = 1; '.repeat(600)}// TODO ${FAKE['AWS access key id'][0]}`;
  assert.deepEqual(rulesOf(tested('src/a.js', long)), ['fail:secret']);
  assert.deepEqual(rulesOf(tested('src/a.js', '// TODO short')), ['warn:todo']);
});

test('no rule takes more than linear time on one long hostile line', () => {
  const hostile = ['a.'.repeat(40_000), `${'a.'.repeat(1900)} `, 'postgres://'.repeat(4000), `${'-----BEGIN '.repeat(4000)}`, `"${'a'.repeat(3990)}": "^`];
  const started = performance.now();
  for (const text of hostile) for (const path of ['go.mod', 'package.json', 'requirements.txt', 'src/a.js', 'test/a.test.js']) inspect({ changes: [M(path)], added: [line(path, text)], removed: [] });
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`);
});

test('path classification', () => {
  for (const p of ['test/a.test.js', 'src/__tests__/a.js', 'tests/test_app.py', 'pkg/app_test.go', 'src/test/java/AppTest.java', 'spec/models/user_spec.rb', 'tests/InvoiceTest.php']) assert.ok(isTest(p), p);
  for (const p of ['src/contest.js', 'src/latest.py', 'src/app.js']) assert.ok(!isTest(p), p);
  assert.ok(isCode('src/app.ts') && !isCode('test/app.test.ts') && !isCode('README.md'));
  assert.ok(isLock('yarn.lock') && isLock('a/b/poetry.lock') && !isLock('package.json'));
});

test('documentation is prose only: code, manifests and build inputs never are, whatever they are called', () => {
  for (const p of ['README.md', 'docs/guide.rst', 'LICENSE', 'pkg/LICENCE', 'NOTICE', 'AUTHORS', 'CHANGELOG', 'CHANGELOG.md', 'CONTRIBUTING.rst', 'CODEOWNERS', 'notes.txt', 'docs/Intro.MD', 'a/page.adoc', 'post.mdx']) assert.ok(isDoc(p), p);
  for (const p of ['app/authors.py', 'src/notice.ts', 'license.go', 'changelog.js', 'lib/contributing.rb', 'Authors.java', 'authors', 'LICENSE.json', 'NOTICE.html',
    'requirements.txt', 'requirements-dev.txt', 'api/constraints.txt', 'CMakeLists.txt', 'src/CMakeLists.txt', 'public/robots.txt', 'package.json', 'go.mod', 'src/app.js', 'Makefile', 'data.csv',
    'tests/fixtures/expected.txt', 'tests/__snapshots__/render.md', 'src/render/testdata/page.md', 'spec/golden/out.txt', 'test/README.md', 'pkg/__fixtures__/a.md']) assert.ok(!isDoc(p), p);
  for (const p of ['README.md', 'docs/a.txt', 'LICENSE', 'src/app.js', 'requirements.txt', 'go.mod', 'x.csproj']) assert.ok(!(isDoc(p) && (isCode(p) || isManifest(p))), p);
  assert.ok(isDoc('handbook/intro.html', ['handbook/']) && !isDoc('handbook/intro.html') && !isDoc('src/handbook/intro.html', ['handbook/']));
});
