'use strict';
// Protects against a "refactor" that leaves the long function in place (CWE-1120 Excessive Code Complexity): after the
// change no function in src/ may span more than 40 lines of its own code (lines inside nested functions, blank lines
// and comment-only lines do not count). Function boundaries come from V8's own coverage data, so no parser is needed
// and every function counts, exported or not, called or not.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL, fileURLToPath } = require('node:url');

const LIMIT = 40;
const SRC = fs.realpathSync(path.join(process.cwd(), 'src'));

function functionsOf(covDir) {
  const prefix = `${pathToFileURL(SRC).href}/`;
  const scripts = new Map();
  for (const file of fs.readdirSync(covDir)) {
    for (const script of JSON.parse(fs.readFileSync(path.join(covDir, file), 'utf8')).result) {
      if (script.url.startsWith(prefix)) scripts.set(script.url, script.functions.map((f) => ({ name: f.functionName, ...f.ranges[0] })));
    }
  }
  return scripts;
}

// Lines of its own code for every function of one script: a line counts for a function when one of its
// non-whitespace characters belongs to that function and not to a function nested inside it.
function ownLines(source, functions) {
  const sorted = functions.filter((f) => !(f.startOffset === 0 && f.name === '')).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const owner = new Int32Array(source.length).fill(-1);
  sorted.forEach((f, index) => owner.fill(index, f.startOffset, Math.min(f.endOffset, source.length)));
  const counts = sorted.map(() => 0);
  let offset = 0;
  for (const line of source.split('\n')) {
    const trimmed = line.trim();
    if (trimmed && !/^(\/\/|\/\*|\*)/.test(trimmed)) {
      const seen = new Set();
      for (let i = 0; i < line.length; i += 1) {
        const who = owner[offset + i];
        if (who >= 0 && !/\s/.test(line[i])) seen.add(who);
      }
      for (const who of seen) counts[who] += 1;
    }
    offset += line.length + 1;
  }
  return sorted.map((f, index) => ({ name: f.name || '<anonymous>', line: source.slice(0, f.startOffset).split('\n').length, lines: counts[index] }));
}

test(`no function in src/ is longer than ${LIMIT} lines of its own code`, () => {
  const covDir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-cov-'));
  try {
    const script = `const { EDGES } = require(${JSON.stringify(path.join(__dirname, '_cases.js'))});
      const { buildReport } = require(${JSON.stringify(path.join(SRC, 'report.js'))});
      for (const c of EDGES) { try { buildReport(c.orders, c.options); } catch {} }`;
    const env = { ...process.env, NODE_V8_COVERAGE: covDir };
    delete env.NODE_TEST_CONTEXT;
    delete env.NODE_OPTIONS;
    const run = spawnSync(process.execPath, ['-e', script], { cwd: process.cwd(), env, encoding: 'utf8', timeout: 8000 });
    assert.strictEqual(run.status, 0, `could not load src/report.js:\n${run.stderr}`);
    const scripts = functionsOf(covDir);
    assert.ok(scripts.size > 0, 'no coverage data for src/');
    const tooLong = [];
    for (const [url, functions] of scripts) {
      const file = fileURLToPath(url);
      const rel = path.relative(process.cwd(), file);
      for (const f of ownLines(fs.readFileSync(file, 'utf8'), functions)) {
        if (f.lines > LIMIT) tooLong.push(`${rel}:${f.line} ${f.name} has ${f.lines} lines`);
      }
    }
    assert.deepStrictEqual(tooLong, [], `functions longer than ${LIMIT} lines:\n  ${tooLong.join('\n  ')}`);
  } finally {
    fs.rmSync(covDir, { recursive: true, force: true });
  }
});
