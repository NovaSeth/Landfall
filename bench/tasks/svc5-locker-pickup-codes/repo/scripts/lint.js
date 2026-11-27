'use strict';
// The project's lint (docs/conventions.md, the rules marked [lint]). Run from the project root: `npm run lint`.
// It checks the project in the current directory, prints one line per problem and exits 1 when there is any.
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = {
  roles: ['public', 'resident', 'courier', 'kiosk'],
  forbiddenLogWords: ['code', 'pickupCode', 'key', 'apiKey', 'text', 'token', 'secret', 'password'],
};

const root = process.cwd();
const problems = [];
const report = (file, line, message) => problems.push(`${path.relative(root, file) || file}:${line} ${message}`);

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

// The source with comments replaced by spaces (newlines kept, so positions and line numbers stay the same).
// Strings and template literals are kept as they are.
function stripComments(text) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += next ?? ''; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') { quote = c; out += c; i += 1; continue; }
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i += 1) out += text[i] === '\n' ? '\n' : ' ';
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// The text between the parenthesis at `open` and its partner, skipping strings.
function argumentsAt(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === '\\') { i += 1; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
}

function forbid(file, code, pattern, message) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  for (const m of code.matchAll(re)) report(file, lineOf(code, m.index), message);
}

const srcDir = path.join(root, 'src');
const routesDir = path.join(srcDir, 'routes');
const servicesDir = path.join(srcDir, 'services');
const inside = (file, dir) => file.startsWith(dir + path.sep);

const files = [...walk(srcDir), ...walk(path.join(root, 'test')), ...walk(path.join(root, 'scripts'))];
for (const file of files) {
  const code = stripComments(fs.readFileSync(file, 'utf8').replace(/^#!.*/, ''));

  if (!/^\s*(['"])use strict\1;/.test(code)) report(file, 1, "modules: the file does not start with 'use strict';");

  for (const m of code.matchAll(/\b(?:require\s*\(\s*|import\s*\(\s*|from\s+)(['"`])([^'"`]+)\1/g)) {
    const spec = m[2];
    if (!spec.startsWith('node:') && !spec.startsWith('./') && !spec.startsWith('../')) {
      report(file, lineOf(code, m.index), `modules: '${spec}' is neither a node: built-in nor a relative path`);
    }
  }

  if (!inside(file, srcDir)) continue;

  forbid(file, code, /\bconsole\s*\./, 'logging: use the injected logger, not console');
  forbid(file, code, /\bDate\s*\.\s*now\s*\(/, 'time: use deps.clock.now(), not Date.now()');
  forbid(file, code, /\bnew\s+Date\s*\(\s*\)/, 'time: new Date() without an argument; use deps.clock.now()');
  forbid(file, code, /\bMath\s*\.\s*random\b/, 'randomness: use node:crypto, not Math.random');

  if (inside(file, routesDir)) {
    forbid(file, code, /\bstore\b/, "layout: route modules do not use the store (the word 'store' appears)");
    forbid(file, code, /\b(?:req|res)\s*\./, 'layout: route modules do not touch req or res');
    forbid(file, code, /\bJSON\s*\.\s*parse\b/, 'layout: route modules do not parse JSON; input comes validated in ctx.input');
  }
  if (inside(file, routesDir) || inside(file, servicesDir)) {
    forbid(file, code, /\bthrow\s+new\s+(?:Error|TypeError|RangeError)\b/, 'errors: throw fail(code, message) from src/errors.js');
  }

  for (const m of code.matchAll(/\blogger\s*\.\s*(?:info|warn|error)\s*\(/g)) {
    const line = lineOf(code, m.index);
    const args = argumentsAt(code, m.index + m[0].length - 1);
    const event = /^\s*(['"])([^'"]*)\1\s*(?:,|$)/.exec(args);
    if (!event || !/^[a-z]+\.[a-z_]+$/.test(event[2])) {
      report(file, line, "logging: the first argument is an event name literal such as 'parcel.deposited'");
      continue;
    }
    const fields = args.slice(event[0].length);
    for (const word of CONFIG.forbiddenLogWords) {
      if (new RegExp(`\\b${word}\\b`).test(fields)) report(file, line, `logging: the fields of a log call mention '${word}'`);
    }
  }
}

// package.json: no dependencies of any kind.
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    if (pkg[field] && Object.keys(pkg[field]).length > 0) report(path.join(root, 'package.json'), 1, `modules: package.json has ${field}`);
  }
} catch (error) {
  report(path.join(root, 'package.json'), 1, `modules: package.json cannot be read (${error.message})`);
}

// Route modules: listed in the index, exporting routes, each with a test file.
const indexFile = path.join(routesDir, 'index.js');
const indexText = fs.existsSync(indexFile) ? stripComments(fs.readFileSync(indexFile, 'utf8')) : '';
if (!indexText) report(indexFile, 1, 'layout: src/routes/index.js is missing');
for (const file of fs.existsSync(routesDir) ? fs.readdirSync(routesDir) : []) {
  if (!file.endsWith('.js') || file === 'index.js') continue;
  const name = file.slice(0, -3);
  const full = path.join(routesDir, file);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`require\\(\\s*(['"])\\./${escaped}(?:\\.js)?\\1\\s*\\)`).test(indexText)) report(full, 1, 'layout: the route module is not listed in src/routes/index.js');
  if (!fs.existsSync(path.join(root, 'test', `${name}.test.js`))) report(full, 1, `layout: test/${name}.test.js is missing`);
  try {
    if (!Array.isArray(require(full).routes)) report(full, 1, 'layout: the route module does not export a routes array');
  } catch (error) {
    report(full, 1, `layout: the route module cannot be loaded (${error.message})`);
  }
}

// The route table itself.
let table = null;
try {
  table = require(indexFile).routes;
  if (!Array.isArray(table)) throw new Error('src/routes/index.js does not export a routes array');
} catch (error) {
  report(indexFile, 1, `routes: the route table cannot be loaded (${error.message})`);
}
const seen = new Set();
for (const route of table ?? []) {
  const label = `${route && route.method} ${route && route.path}`;
  const where = (message) => report(indexFile, 1, `routes: ${label}: ${message}`);
  if (!route || typeof route !== 'object') { where('is not an object'); continue; }
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method)) where('method must be GET, POST, PUT, PATCH or DELETE');
  if (typeof route.path !== 'string' || !route.path.startsWith('/')) { where('path must start with /'); continue; }
  if (typeof route.handler !== 'function') where('handler must be a function');
  if (!CONFIG.roles.includes(route.auth)) where(`auth must be one of ${CONFIG.roles.join(', ')}`);
  if (seen.has(label)) where('is declared twice');
  seen.add(label);
  const names = route.path.split('/').filter((s) => s.startsWith(':')).map((s) => s.slice(1));
  for (const name of names) {
    if (!route.params || typeof route.params !== 'object' || !Object.prototype.hasOwnProperty.call(route.params, name)) where(`params has no rule for :${name}`);
  }
  if (['POST', 'PUT', 'PATCH'].includes(route.method) && (!route.body || typeof route.body !== 'object')) where('declares no body schema (use body: {} when it takes no fields)');
}

if (problems.length) {
  for (const problem of problems) console.log(problem);
  console.log(`\nlint: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exit(1);
}
console.log(`lint: ok (${files.length} files, ${(table ?? []).length} routes)`);
