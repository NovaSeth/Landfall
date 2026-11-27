// Synchronous git access, hardened against the repository it inspects. git() never throws: a failure is
// { ok: false, why }. The functions built on it return null where the hooks need "unknown" and throw GitError where the
// gate needs to say why it could not read the change.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isDoc } from './paths.mjs';
import { dataDirOk } from './store.mjs';

// The inspected repository's configuration must not be able to run a command (fsmonitor, hooks) or to pose as a
// repository (a tracked directory shaped like a bare one). Paths are always read from NUL-separated output, which no
// setting can quote or reorder.
const HARDENED = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'safe.bareRepository=explicit'];
const MAX_OUTPUT = 64 * 1024 * 1024;
// A commit or tree id (SHA-1 or SHA-256). Nothing else read from a file or from git is ever passed on as a revision.
export const ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export class GitError extends Error {}

// deadline: an absolute time (ms) that a series of calls shares; each call gets what is left of it.
export function git(cwd, args, { timeout = 15_000, deadline = Infinity, env = {}, encoding = 'utf8' } = {}) {
  const ms = Math.min(timeout, deadline - Date.now());
  if (!(ms > 0)) return { ok: false, why: `git ${args[0]}: no time left`, status: null, out: '', err: '' };
  const result = spawnSync('git', [...HARDENED, ...args], { cwd, timeout: ms, killSignal: 'SIGKILL', encoding, maxBuffer: MAX_OUTPUT, env: { ...process.env, ...env } });
  const err = String(result.stderr ?? '');
  const code = result.error?.code;
  const said = err.split('\n').find((line) => /^(fatal|error):/.test(line)) ?? err.trim().split('\n')[0];
  const why = code === 'ENOENT' ? `git could not be started in ${cwd}: is it installed and on PATH?`
    : code === 'ETIMEDOUT' ? `git ${args[0]} did not finish within ${Math.ceil(ms / 1000)} s`
    : code === 'ENOBUFS' ? `git ${args[0]} printed more than ${MAX_OUTPUT >> 20} MB`
    : result.error ? `git ${args[0]}: ${result.error.message}`
    : result.status !== 0 ? `git ${args[0]} failed (${result.signal ?? `exit ${result.status}`})${said ? `: ${said}` : ''}`
    : null;
  return { ok: why === null, why, status: result.status, out: result.stdout ?? '', err };
}

const must = (result) => { if (!result.ok) throw new GitError(result.why); return result.out; };

// True when dir or a directory above it holds a ".git" entry, or the environment names a repository.
const gitAbove = (dir) => !!process.env.GIT_DIR || existsSync(join(dir, '.git')) || (dirname(dir) !== dir && gitAbove(dirname(dir)));

// The repository that contains cwd: its working-tree root and its git directory (per worktree). Null when cwd is in no
// repository, which is decided on the file system: git's own message depends on its version and language. Any other
// failure throws: "git is missing" or "git refused this repository" is not "nothing to inspect".
export function repo(cwd, opts) {
  const found = git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir'], opts);
  if (!found.ok && !gitAbove(resolve(cwd))) return null;
  const [root, gitDir, ...rest] = must(found).trimEnd().split('\n');
  if (!root || !gitDir || rest.length) throw new GitError('git rev-parse printed something unexpected (a newline in the path?)');
  return { root, gitDir, dataDir: join(gitDir, 'landfall') };
}

// The id a revision names, or null when it names nothing.
function rev(root, spec, opts) {
  const found = git(root, ['rev-parse', '--verify', '-q', '--end-of-options', spec], opts);
  if (found.status === 1) return null;
  const id = must(found).trim();
  if (!ID.test(id)) throw new GitError('git rev-parse printed something that is not an object id');
  return id;
}

// HEAD's commit id; null in a repository without a commit.
export const headCommit = (root, opts) => rev(root, 'HEAD^{commit}', opts);
// The base to compare against when there is no commit. Asked from git because its id depends on the hash algorithm.
export const emptyTree = (root, opts) => must(git(root, ['hash-object', '--no-filters', '-t', 'tree', '/dev/null'], opts)).trim();

// Where the gate's comparison starts: { from, base, label }, or null when ref names nothing usable. "base" is what the
// receipt records: the commit the comparison really started at, or "none" for the empty tree. Two readings of a commit:
// "what this branch added" starts at its merge base with HEAD, so on a branch behind its target the target's newer
// commits are not this change (--base); "everything since then" starts at the commit itself, so history that was
// rewound or rewritten since is part of the change (exact: --since, which the Stop hook names).
export function resolveBase(root, ref = 'HEAD', exact = false) {
  // A ref comes from the command line: one that looks like an option or holds control characters is refused, never passed on.
  if (typeof ref !== 'string' || !ref || ref.startsWith('-') || /[\s\0-\x1f\x7f]/.test(ref)) return null;
  const commit = rev(root, `${ref}^{commit}`);
  if (commit) {
    const fork = exact ? commit : git(root, ['merge-base', commit, 'HEAD']).out.trim(); // none (unrelated history, no commit on HEAD): the commit itself
    const from = ID.test(fork) ? fork : commit;
    return { from, base: from, label: from === commit ? ref : `${ref} (from the merge base ${from.slice(0, 12)})` };
  }
  const tree = rev(root, `${ref}^{tree}`);
  if (!tree && ref !== 'HEAD') return null;
  const empty = emptyTree(root);
  return !tree || tree === empty ? { from: empty, base: 'none', label: 'the empty tree' } : { from: tree, base: tree, label: ref };
}

// State id: what the working tree holds now, told from names and lstat alone. No object is written and no filter runs,
// so the hooks can afford it and it executes nothing the repository supplies. Committing the same content leaves it
// unchanged; any edit changes it (a same-size one through the nanosecond mtime, one that keeps the mtime through the
// size). A file rewritten with the same content counts as changed: the hooks never read content. Returns { id, code,
// nested: [path] }, or null when git cannot list the files, a file cannot be examined, or time runs out. "code" is the
// same id over everything that is not documentation (opts.docs: the project's own prefixes).
export function stateOf(r, opts = {}) {
  let listed;
  try { listed = listFiles(r, opts); } catch { return null; }
  const all = createHash('sha256');
  const code = createHash('sha256');
  const nested = [];
  for (const [i, { path, file }] of listed.entries()) {
    if (i % 4096 === 4095 && Date.now() > (opts.deadline ?? Infinity)) return null;
    let st;
    try { st = lstatSync(file, { bigint: true }); } catch (error) {
      // Deleted from the working tree but still in the index: left out, exactly as it will be once the deletion is committed.
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      return null;
    }
    const entry = `${path}\0${st.size}\0${st.mtimeNs}\0${st.mode}\n`;
    all.update(entry);
    if (!isDoc(path, opts.docs)) code.update(entry);
    // git lists a repository inside this one (a submodule, a nested clone) as one entry and never looks inside.
    if (st.isDirectory() && existsSync(join(r.root, path, '.git'))) nested.push(path);
  }
  return { id: all.digest('hex'), code: code.digest('hex'), nested };
}

// Every file git tracks or would add here (untracked ones too, .gitignore respected), sorted: [{ path, file }]. "path"
// is text for reports, "file" the bytes for the file system, because a file name need not be valid UTF-8.
export function listFiles(r, opts = {}) {
  const out = must(git(r.root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { ...opts, encoding: 'latin1' }));
  const prefix = Buffer.from(`${r.root}/`);
  return [...new Set(out.split('\0'))].filter(Boolean).sort().map((name) => {
    const bytes = Buffer.from(name, 'latin1');
    return { path: bytes.toString('utf8'), file: Buffer.concat([prefix, bytes]) };
  });
}

// Content snapshot: the working tree as a git tree (tracked and untracked files, .gitignore respected), for the gate's
// diff. "git add" may run the repository's clean filters, so only "landfall check" does this, never a hook. The index and
// the objects it writes are private files under <git-dir>/landfall/, removed afterwards: the user's index and object
// store are only read. They live in a directory of their own, created under a name nobody can know in advance, so
// nothing planted in the data directory (a symbolic link, a FIFO) is ever opened. use(tree, run) receives the tree id
// and a git that sees the private objects.
export function withSnapshot(r, use) {
  if (!dataDirOk(r.dataDir, true)) throw new GitError(`cannot write to ${r.dataDir}: it must be a directory this user can create or write`);
  let scratch;
  try {
    let index;
    let objects;
    try {
      scratch = mkdtempSync(join(r.dataDir, 'tmp-'));
      index = join(scratch, 'index');
      objects = join(scratch, 'objects');
      mkdirSync(objects);
      const real = join(r.gitDir, 'index');
      if (existsSync(real)) {
        // Reuse git's stat cache, and keep the index's own timestamp (rounded down): git re-reads any file modified at or
        // after that moment. A fresh timestamp on the copy would make a same-size edit in the same second invisible.
        copyFileSync(real, index);
        const { atime, mtimeMs } = statSync(real);
        utimesSync(index, atime, new Date(Math.floor(mtimeMs / 1000) * 1000));
      }
    } catch (error) {
      throw new GitError(`cannot write to ${r.dataDir}: ${error.message}`);
    }
    const store = resolve(r.root, must(git(r.root, ['rev-parse', '--git-path', 'objects'])).trimEnd());
    // Quoted the way git reads this list, so a ":" in a path does not split it.
    const alternates = [JSON.stringify(store), process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES].filter(Boolean).join(':');
    const env = { GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: alternates };
    const run = (args, timeout = 60_000) => must(git(r.root, args, { env, timeout }));
    run(['add', '-A'], 300_000);
    const tree = run(['write-tree']).trim();
    if (!ID.test(tree)) throw new GitError('git write-tree printed something that is not an object id');
    return use(tree, run);
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

// These pin the output of "git diff" against the user's and the repository's configuration: renames, colour, and the
// external diff and text-conversion programs, which would run a command and could show other text than the file
// holds. The two revisions are object ids and nothing else, so neither can be read as an option.
const diffArgs = (from, to, ...format) => {
  if (!ID.test(from) || !ID.test(to)) throw new GitError('not an object id');
  return ['diff', ...format, '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', from, to];
};

// Paths that differ between two trees (or a commit and a tree), as [{ status, path }].
export function changedPaths(run, from, to) {
  const parts = run(diffArgs(from, to, '--name-status', '-z')).split('\0');
  const changes = [];
  for (let i = 0; i + 1 < parts.length; i += 2) changes.push({ status: parts[i], path: parts[i + 1] });
  return changes;
}

// The whole difference: { changes, added: [{ path, line, text }], removed: [{ path, text }] }.
export function diffOf(run, from, to) {
  const changes = changedPaths(run, from, to);
  // --text: a file that git or .gitattributes calls binary is still read, or a change could switch off its own inspection.
  return { changes, ...parsePatch(run(diffArgs(from, to, '--text', '--unified=0', '--submodule=short')), changes) };
}

// Reads a patch by its structure. Paths come from the list above (NUL-separated, so never quoted or cut): the i-th
// "diff --git" section belongs to the i-th path. Hunk bodies are consumed by the line counts in their "@@" header, so
// a content line that looks like a header ("++ /dev/null", "-- comment") is content. Anything that does not add up throws.
export function parsePatch(patch, changes) {
  // A change of type (file to link) is one path and two sections: the old file removed, the new one added.
  const paths = changes.flatMap((c) => (c.status === 'T' ? [c.path, c.path] : [c.path]));
  const rows = patch.split('\n');
  // UTF-16 text arrives as characters separated by NUL bytes: without them the rules can read it.
  const clean = (row) => (row.includes('\0') ? row.replaceAll('\0', '') : row).slice(1);
  const added = [];
  const removed = [];
  let section = -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].startsWith('diff --git ')) { section += 1; continue; }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(rows[i]);
    if (!hunk) continue; // the lines between "diff --git" and the first hunk, and "\ No newline at end of file"
    const path = paths[section];
    let [oldLeft, line, newLeft] = [Number(hunk[1] ?? 1), Number(hunk[2]), Number(hunk[3] ?? 1)];
    while (oldLeft > 0 || newLeft > 0) {
      const row = rows[i += 1];
      if (row === undefined || path === undefined) throw new GitError('the diff does not match its list of paths');
      if (row[0] === '+') { added.push({ path, line, text: clean(row) }); line += 1; newLeft -= 1; }
      else if (row[0] === '-') { removed.push({ path, text: clean(row) }); oldLeft -= 1; }
      else if (row[0] !== '\\') { line += 1; oldLeft -= 1; newLeft -= 1; } // a context line; "\" marks a missing final newline
    }
  }
  if (section + 1 !== paths.length) throw new GitError('the diff does not match its list of paths');
  return { added, removed };
}
