// landfall secrets: look for credentials in every file of the working tree (tracked and untracked, .gitignore respected).
// The gate only reads what a change adds; this reads what is already there. It prints locations and kinds, never values.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { git, repo } from './git.mjs';
import { isLock } from './paths.mjs';
import { findCredentialAssignments, findSecrets } from './secrets.mjs';

const MAX_BYTES = 1024 * 1024;

export function scanTree(cwd = process.cwd()) {
  const r = repo(cwd);
  if (!r) return { usage: ['landfall secrets: not inside a git repository'] };
  const listed = git(r.root, ['ls-files', '-co', '--exclude-standard', '-z']);
  if (!listed.ok) return { usage: ['landfall secrets: could not list the files of this repository'] };
  const certain = [];
  const possible = [];
  let files = 0;
  for (const path of listed.out.split('\0').filter(Boolean)) {
    if (isLock(path)) continue;
    let text;
    try {
      const file = join(r.root, path);
      if (!statSync(file).isFile() || statSync(file).size > MAX_BYTES) continue;
      text = readFileSync(file, 'utf8');
    } catch { continue; }
    if (text.slice(0, 8000).includes('\0')) continue; // binary
    files += 1;
    const lines = text.split('\n').map((line, i) => ({ path, line: i + 1, text: line }));
    const fixed = findSecrets(lines);
    certain.push(...fixed);
    possible.push(...findCredentialAssignments(lines).filter((p) => !fixed.some((f) => f.line === p.line)));
  }
  return { files, certain, possible };
}

export function renderScan(result) {
  if (result.usage) return `${result.usage.join('\n')}\n`;
  const out = [`landfall secrets: ${result.files} file(s) read`];
  for (const f of result.certain) out.push(`  FAIL  ${f.path}:${f.line}: ${f.kind}`);
  for (const f of result.possible) out.push(`  note  ${f.path}:${f.line}: ${f.kind}`);
  out.push(result.certain.length
    ? `FAIL: ${result.certain.length} credential(s) in a recognised format. Remove each from the tree and its history, and rotate it.`
    : `PASS: no credential in a recognised format${result.possible.length ? `; ${result.possible.length} note(s) need a person's look` : ''}`);
  return `${out.join('\n')}\n`;
}
