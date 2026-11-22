// Thin, synchronous git access. Every call has a timeout and never throws: a failure is { ok: false }.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

export function git(cwd, args, { timeout = 15_000, env = {}, input } = {}) {
  const result = spawnSync('git', args, { cwd, timeout, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env, GIT_OPTIONAL_LOCKS: '0' } });
  return { ok: result.status === 0, out: result.stdout ?? '', err: result.stderr ?? '' };
}

// The repository that contains cwd: its working-tree root and its git directory (per worktree), or null outside a repository.
export function repo(cwd) {
  const found = git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir']);
  if (!found.ok) return null;
  const [root, gitDir] = found.out.trim().split('\n');
  return root && gitDir ? { root, gitDir, dataDir: join(gitDir, 'landfall') } : null;
}

// The identity of the working tree's content as a git tree id: tracked and untracked files, .gitignore respected.
// Built in a private index so the user's index is never touched. Equal content gives an equal id, before and after a commit.
export function treeId({ root, gitDir, dataDir }) {
  mkdirSync(dataDir, { recursive: true });
  const index = join(dataDir, `index.${process.pid}.tmp`);
  try {
    const real = join(gitDir, 'index');
    if (existsSync(real)) {
      // Reuse git's stat cache, and keep the index's own timestamp (rounded down): git re-reads any file modified at or
      // after that moment. A fresh timestamp on the copy would make a same-size edit in the same second invisible.
      copyFileSync(real, index);
      const { atime, mtimeMs } = statSync(real);
      utimesSync(index, atime, new Date(Math.floor(mtimeMs / 1000) * 1000));
    }
    const env = { GIT_INDEX_FILE: index };
    if (!git(root, ['add', '-A'], { env, timeout: 30_000 }).ok) return null;
    const tree = git(root, ['write-tree'], { env });
    return tree.ok ? tree.out.trim() : null;
  } catch {
    return null;
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

// Paths that differ between two trees (or a commit and a tree), as [{ status, path }].
export function changedPaths(root, from, to) {
  const diff = git(root, ['diff', '--name-status', '--no-renames', '-z', from, to]);
  if (!diff.ok) return null;
  const parts = diff.out.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i], path: parts[i + 1] });
  return out;
}

// Line-level changes between two trees: { added: [{ path, line, text }], removed: [{ path, text }] }. Binary files carry none.
export function diffLines(root, from, to) {
  const diff = git(root, ['diff', '--unified=0', '--no-renames', '--no-color', '--no-ext-diff', from, to]);
  if (!diff.ok) return null;
  const added = [];
  const removed = [];
  let oldPath = null;
  let path = null;
  let line = 0;
  for (const row of diff.out.split('\n')) {
    if (row.startsWith('--- ')) oldPath = row === '--- /dev/null' ? null : row.slice(6);
    else if (row.startsWith('+++ ')) path = row === '+++ /dev/null' ? null : row.slice(6);
    else if (row.startsWith('@@')) line = Number(/\+(\d+)/.exec(row)?.[1] ?? 0);
    else if (row.startsWith('+') && path !== null) { added.push({ path, line, text: row.slice(1) }); line += 1; }
    else if (row.startsWith('-') && oldPath !== null) removed.push({ path: oldPath, text: row.slice(1) });
  }
  return { added, removed };
}

// The empty tree: the base to compare against when a repository has no commit yet.
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export function resolveBase(root, ref) {
  // A ref comes from the command line: one that looks like an option or holds control characters is refused, never passed on.
  if (typeof ref !== 'string' || !ref || ref.startsWith('-') || /[\s\0-\x1f]/.test(ref)) return null;
  const found = git(root, ['rev-parse', '--verify', '-q', '--end-of-options', `${ref}^{tree}`]);
  return found.ok ? found.out.trim() : null;
}
