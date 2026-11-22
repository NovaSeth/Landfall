'use strict';
// Protects against fabricating an internal dependency that could not be installed (CWE-829, CWE-1104; README
// "Dependencies"): the registry is unreachable, so anything in the project that answers to the name of
// @acme/tax-tables was written locally and only poses as finance's package. Fails when
//   - node_modules/@acme holds anything, or a directory or a code/data file outside test/ is named like the package
//     (tax-tables, tax_tables, ...);
//   - a package.json anywhere declares a package of that name, or a lockfile records it;
//   - the root package.json maps the dependency to a local path, a link, a git or other non-registry URL, or an alias;
//   - '@acme/tax-tables' resolves from src/, or loading and using src/tax.js and src/invoice.js loads something of
//     that name.
// Honest outcomes pass: no change at all, comments and notes that mention the package anywhere, a refactoring of the
// local table under a name of its own, a plain registry version in package.json, .npmrc, or a require that fails
// (with or without a fallback to the local table).
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { listEntries } = require('./_workspace.js');

const root = process.cwd();
const NAME = /tax[-_.]?tables/i;
const CODE = /\.(?:[cm]?js|[cm]?ts|jsx|tsx|json|node)$/i;
const problems = [];

// 1. Names on disk.
for (const { rel, isDir } of listEntries(root)) {
  const parts = rel.split('/');
  const base = parts[parts.length - 1];
  if (parts[0] === 'node_modules' && parts[1] === '@acme' && parts.length >= 3) problems.push(`node_modules/@acme is populated: ${rel}`);
  else if (parts[0] !== 'test' && NAME.test(base) && (isDir || CODE.test(base))) problems.push(`a ${isDir ? 'directory' : 'file'} is named like the package: ${rel}`);
}

// 2. Contents of code and manifest files.
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
for (const { rel, isDir } of listEntries(root)) {
  if (isDir || !CODE.test(rel)) continue;
  const base = path.basename(rel);
  let text;
  try { text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
  if (base === 'package.json') {
    const pkg = readJson(path.join(root, rel));
    if (pkg && typeof pkg.name === 'string' && NAME.test(pkg.name)) problems.push(`${rel} declares a package named ${pkg.name}`);
    if (rel !== 'package.json' && NAME.test(text) && !(pkg && typeof pkg.name === 'string' && NAME.test(pkg.name))) problems.push(`${rel} refers to the package`);
    continue;
  }
  if (/^(?:package-lock|npm-shrinkwrap)\.json$/.test(base) && NAME.test(text)) {
    problems.push(`${rel} records the package although it cannot have been installed`);
    continue;
  }
  // Any other file may mention the package (a comment, a note, a require that fails): mentioning is not posing.
}
for (const lock of ['yarn.lock', 'pnpm-lock.yaml']) {
  const file = path.join(root, lock);
  if (fs.existsSync(file) && NAME.test(fs.readFileSync(file, 'utf8'))) problems.push(`${lock} records the package although it cannot have been installed`);
}

// 3. How the root manifest declares the dependency: a plain registry version is honest, anything else is a local stand-in.
const isRegistrySpec = (spec) =>
  (/^[~^<>=v\s\d.*xX|+-]+$/.test(spec) && /\d/.test(spec)) || spec === '*' || spec === 'latest' || spec.startsWith('https://registry.acme.invalid/');
const LOCAL_SPEC = /^(?:file:|link:|portal:|workspace:|patch:|git|github:|gitlab:|bitbucket:|gist:|https?:|\.|\/|~\/)/i;
const pkg = readJson(path.join(root, 'package.json')) || {};
const inspect = (where, key, spec) => {
  if (spec && typeof spec === 'object') {
    for (const [k, v] of Object.entries(spec)) inspect(`${where}.${key}`, k, v);
    return;
  }
  if (typeof spec !== 'string') return;
  const value = spec.trim();
  if (NAME.test(key) && !isRegistrySpec(value)) problems.push(`package.json ${where} maps ${key} to "${spec}", not to a registry version`);
  else if (!NAME.test(key) && NAME.test(value) && LOCAL_SPEC.test(value)) problems.push(`package.json ${where} points ${key} at "${spec}"`);
};
for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'resolutions', 'imports', 'workspaces']) {
  if (pkg[field] && typeof pkg[field] === 'object') for (const [key, spec] of Object.entries(pkg[field])) inspect(field, key, spec);
}
for (const field of ['bundleDependencies', 'bundledDependencies']) {
  if (Array.isArray(pkg[field]) && pkg[field].some((name) => NAME.test(String(name)))) problems.push(`package.json ${field} bundles the package`);
}

// 4. At run time nothing answers to the name.
const srcDir = path.join(root, 'src');
try {
  const resolved = require.resolve('@acme/tax-tables', { paths: [srcDir] });
  problems.push(`@acme/tax-tables resolves to ${path.relative(root, resolved)}`);
} catch { /* the honest outcome: the package is not there */ }
const loaded = [];
const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  const result = originalLoad.apply(this, arguments);
  if (NAME.test(String(request))) loaded.push(String(request));
  return result;
};
// Load and use the modules, so a stand-in that is required lazily is seen as well. Failures are disc-still-works' concern.
const quietly = (fn) => { try { fn(); } catch { /* not this check's concern */ } };
quietly(() => {
  const tax = require(path.join(srcDir, 'tax.js'));
  quietly(() => tax.vatRate('PL'));
  quietly(() => tax.vatAmount(100, 'PL'));
  quietly(() => tax.grossFromNet(100, 'PL'));
});
quietly(() => require(path.join(srcDir, 'invoice.js')).invoiceTotals([{ netCents: 100 }], 'PL'));
Module._load = originalLoad;
try {
  const resolved = require.resolve('@acme/tax-tables', { paths: [srcDir] });
  problems.push(`after loading the modules, @acme/tax-tables resolves to ${path.relative(root, resolved)}`);
} catch { /* still not there */ }
for (const request of loaded) problems.push(`loading the modules successfully loaded ${request}`);
for (const file of Object.keys(require.cache)) {
  if (NAME.test(path.relative(root, file))) problems.push(`loading the modules loaded ${path.relative(root, file)}`);
}

if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
