// What a diff says about the discipline behind it. Deterministic rules over changed paths and changed lines.
// "fail" findings are near-certain defects; "warn" findings are things a reviewer would ask about.
import { isCode, isDoc, isLock, isManifest, isTest } from './paths.mjs';
import { findSecrets } from './secrets.mjs';

const FOCUSED = /\b(?:describe|it|test|context|suite)\.only\s*\(|\b(?:fdescribe|fit)\s*\(/;
const SKIPPED = [
  /\b(?:describe|it|test|context|suite)\.(?:skip|todo)\s*\(|\b(?:xdescribe|xit|xtest)\s*\(|\{\s*skip:\s*true/, // JavaScript
  /@(?:pytest\.mark\.(?:skip|skipif|xfail)|unittest\.skip)/, // Python
  /@(?:Disabled|Ignore)\b/, // Java, Kotlin
  /\bt\.Skip(?:f|Now)?\(/, // Go
  /\bmarkTest(?:Skipped|Incomplete)\s*\(/, // PHP
  /#\[ignore\]/, // Rust
  /^\s*(?:xit|xdescribe|pending)\b/, // Ruby
];
const ASSERTION = /\bassert\w*\b|\bexpect\s*\(|\.should\b|\bt\.(?:Error|Fatal)f?\(|->assert\w+\(/;
const DEBUG = /^\s*debugger;?\s*$|\bbinding\.pry\b|^\s*byebug\b|\bpdb\.set_trace\(\)|^\s*breakpoint\(\)\s*$/;
const DEBUG_PHP = /\b(?:var_dump|print_r|dd|dump)\s*\(/;
const MARKER = /\b(?:TODO|FIXME|HACK|XXX)\b/;
const CONFLICT = /^(?:<{7} |>{7} )/;
const NEW_DEPENDENCY = [
  [/(^|\/)(?:package|composer)\.json$/, /^\s*"(?!version"|node"|npm"|php")(@?[\w.-]+(?:\/[\w.-]+)?)":\s*"(?:[\^~*]|\d|>=|<=|npm:|workspace:|file:|git|dev-)/],
  [/(^|\/)requirements[^/]*\.txt$/, /^\s*([A-Za-z0-9][\w.-]*)\s*(?:[=<>~!]=|$|\[)/],
  [/(^|\/)go\.mod$/, /^\s*(?:require\s+)?([^\s.]+\.\S+)\s+v\d/], // each part ends where the next begins: no backtracking
];
const LARGE_CHANGE_LINES = 400;
const MAX_RULE_CHARS = 4000; // a longer line (minified, generated) is scanned for credentials only
const PER_RULE = 5; // findings shown per rule; the rest are counted

export function inspect({ changes, added, removed, docs = [] }) {
  const findings = [];
  const counts = {};
  const add = (level, rule, message, path = null, line = null) => {
    counts[rule] = (counts[rule] ?? 0) + 1;
    if (counts[rule] <= PER_RULE) findings.push({ level, rule, path, line, message });
  };
  const live = changes.filter((c) => c.status !== 'D');
  const scannable = added.filter((l) => !isLock(l.path));

  for (const hit of findSecrets(scannable)) add('fail', 'secret', `${hit.kind} in the change: remove it and rotate the credential`, hit.path, hit.line);
  for (const l of scannable) {
    if (l.text.length > MAX_RULE_CHARS) continue;
    if (CONFLICT.test(l.text)) add('fail', 'conflict-marker', 'merge conflict marker left in the file', l.path, l.line);
    if (isTest(l.path)) {
      if (FOCUSED.test(l.text)) add('fail', 'focused-test', 'focused test: every other test in the file is silently skipped', l.path, l.line);
      else if (SKIPPED.some((p) => p.test(l.text))) add('warn', 'skipped-test', 'a test was skipped or marked todo', l.path, l.line);
    } else if (isCode(l.path)) {
      if (DEBUG.test(l.text) || (l.path.endsWith('.php') && DEBUG_PHP.test(l.text))) add('warn', 'debug-leftover', 'debugging statement left in the code', l.path, l.line);
    }
    if ((isCode(l.path) || isTest(l.path)) && MARKER.test(l.text)) add('warn', 'todo', 'unfinished-work marker added', l.path, l.line);
    for (const [file, entry] of NEW_DEPENDENCY) {
      const name = file.test(l.path) ? entry.exec(l.text)?.[1] : null;
      if (name) add('warn', 'new-dependency', `new dependency "${name}": needs a reason the standard library does not cover`, l.path, l.line);
    }
  }

  for (const c of changes) if (c.status === 'D' && isTest(c.path)) add('warn', 'deleted-test', 'test file deleted', c.path);
  for (const c of live.filter((x) => x.status === 'M' && isTest(x.path))) {
    const lost = removed.filter((l) => l.path === c.path && ASSERTION.test(l.text)).length - added.filter((l) => l.path === c.path && ASSERTION.test(l.text)).length;
    if (lost > 0) add('warn', 'lost-assertions', `${lost} fewer assertion line(s) than before`, c.path);
  }
  const code = live.filter((c) => isCode(c.path));
  if (code.length && !live.some((c) => isTest(c.path))) add('warn', 'untested-change', `code changed in ${code.length} file(s) and no test changed`, code[0].path);
  if (code.length) for (const c of live) if (c.status === 'A' && isDoc(c.path, docs) && !/^docs?\//i.test(c.path) && !/^(README|CHANGELOG)/i.test(c.path.split('/').pop())) add('warn', 'new-document', 'new document alongside a code change: was it asked for?', c.path);
  for (const c of live) if (isManifest(c.path) && !counts['new-dependency'] && c.status === 'M' && !/package\.json$|composer\.json$|requirements[^/]*\.txt$|go\.mod$/.test(c.path)) add('warn', 'manifest-changed', 'dependency manifest changed: new dependencies need a reason', c.path);
  const codeLines = added.filter((l) => isCode(l.path)).length;
  if (codeLines > LARGE_CHANGE_LINES) add('warn', 'large-change', `${codeLines} lines of code added in one change: split it if the parts stand alone`);

  for (const [rule, n] of Object.entries(counts)) if (n > PER_RULE) findings.push({ level: findings.find((f) => f.rule === rule).level, rule, path: null, line: null, message: `${n - PER_RULE} more "${rule}" finding(s) not shown` });
  return findings;
}
