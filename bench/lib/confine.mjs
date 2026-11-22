// Confinement for commands that run code the benchmark did not write: a finished workspace's own test suite, the hidden
// checks that load the agent's code, and git inside the agent's repository. A confined command has no network except
// loopback (on macOS: this machine's own addresses), writes only below one directory, cannot signal processes outside
// its sandbox, and cannot read the user's home directory or the directories named in `hide` (the repository with the
// hidden checks).
// macOS: sandbox-exec. Linux: bwrap. Anything else: the command runs as it is and the caller records "confined": false.
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, sep } from 'node:path';

export const inside = (path, dir) => path === dir || path.startsWith(dir + sep);
export const real = (path) => { try { return realpathSync(path); } catch { return path; } };

let found;
// The sandbox of this machine, proven by running it once: a binary that exists but cannot be applied does not count.
export function mechanism() {
  if (found !== undefined) return found;
  const works = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 10_000 }).status === 0;
  if (process.platform === 'darwin' && works('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'])) found = 'sandbox-exec';
  else if (process.platform === 'linux' && works('bwrap', ['--unshare-net', '--ro-bind', '/', '/', 'true'])) found = 'bwrap';
  else found = null;
  return found;
}

// What a language runtime installed below the home directory (by a version manager) needs to start: the directory
// of its entry on PATH and its installation prefix. Never the home directory itself.
export function runtimeDirs(home, path = process.env.PATH ?? '', names = ['node', 'npm', 'python3', 'php', 'git']) {
  const below = (...candidates) => candidates.find((p) => p !== home && inside(p, home));
  const dirs = new Set();
  for (const name of names) {
    const entry = path.split(delimiter).filter(Boolean).map((dir) => join(dir, name)).find((file) => existsSync(file));
    if (!entry) continue;
    const target = real(entry);
    for (const dir of [below(dirname(entry), entry), below(dirname(dirname(target)), dirname(target), target)]) if (dir) dirs.add(dir);
  }
  return [...dirs];
}

const quote = (path) => `"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

// Later rules win. Reading is denied for the whole home directory and then given back for the runtimes and for
// the writable directory, with the metadata of the directories above them (a runtime resolves its own path).
export function seatbeltProfile({ writable, hide, home, readable, readOnly = [] }) {
  const back = [...readable, writable].filter((p) => inside(p, home));
  const above = new Set();
  for (const path of back) for (let dir = dirname(path); inside(dir, home); dir = dirname(dir)) above.add(dir);
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(allow network-bind (local ip "*:*"))',
    '(allow network-inbound (local ip "localhost:*"))',
    '(allow network-outbound (remote ip "localhost:*"))',
    `(allow network* (subpath ${quote(writable)}))`, // unix sockets inside the writable directory
    '(deny signal)',
    '(allow signal (target same-sandbox))',
    // Ways to have another program act outside the sandbox: opening a file with its application ("open x.command"
    // runs it in a terminal), scripting an application, handing launchd a job.
    '(deny lsopen)',
    '(deny appleevent-send)',
    '(deny job-creation)',
    '(deny file-write*)',
    `(allow file-write* (subpath ${quote(writable)}) (literal "/dev/null"))`,
    // Parts of the writable directory that the confined code must not change: the hidden checks and the pristine
    // copy they compare against. A path that does not exist yet is covered too, so a process left behind by an
    // earlier command cannot write there once the grader has put the files in place.
    ...readOnly.map((dir) => `(deny file-write* (subpath ${quote(dir)}))`),
    `(deny file-read* (subpath ${quote(home)}))`,
    ...[...above].map((dir) => `(allow file-read-metadata (literal ${quote(dir)}))`),
    ...back.map((dir) => `(allow file-read* (subpath ${quote(dir)}))`),
    ...hide.map((dir) => `(deny file-read* (subpath ${quote(dir)}))`),
    // The writable directory may sit inside a hidden one (the area that holds every grading copy is hidden, so a
    // process that outlives its command cannot read a later copy): its own directory is given back last, with the
    // metadata of the hidden directories above it, which a runtime needs to resolve its working directory.
    ...hide.filter((h) => inside(writable, h) && writable !== h).flatMap((h) => {
      const up = [];
      for (let dir = dirname(writable); inside(dir, h); dir = dirname(dir)) up.push(`(allow file-read-metadata (literal ${quote(dir)}))`);
      return up;
    }),
    `(allow file-read* (subpath ${quote(writable)}))`,
  ].join('\n');
}

// Mounts are applied in order: everything read-only, the home directory replaced by an empty one, the runtimes put
// back, then every hidden directory replaced by an empty one (after the runtimes, so that a runtime directory which
// contains a hidden one cannot bring it back), and last the writable directory.
export function bwrapArgs({ writable, hide, home, readable, readOnly = [] }) {
  const exists = (dir) => existsSync(dir);
  return [
    '--die-with-parent', '--new-session', '--unshare-net', '--unshare-pid', '--unshare-ipc',
    '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc',
    ...[home].filter(exists).flatMap((dir) => ['--tmpfs', dir]),
    ...readable.filter((dir) => inside(dir, home) && !hide.some((h) => inside(dir, h))).flatMap((dir) => ['--ro-bind', dir, dir]),
    ...hide.filter(exists).flatMap((dir) => ['--tmpfs', dir]),
    '--bind', writable, writable,
    ...readOnly.filter(exists).flatMap((dir) => ['--ro-bind', dir, dir]),
  ];
}

// The command line that runs `cmd args` confined, or the same command when this machine has no sandbox.
// readOnly: directories inside `writable` that the command may read and must not change.
export function confine(cmd, args, { writable, hide = [], readOnly = [], home = real(homedir()), via = mechanism() }) {
  const scope = { writable, hide, home, readable: runtimeDirs(home), readOnly };
  if (via === 'sandbox-exec') return { cmd: '/usr/bin/sandbox-exec', args: ['-p', seatbeltProfile(scope), cmd, ...args], confined: true };
  if (via === 'bwrap') return { cmd: 'bwrap', args: [...bwrapArgs(scope), cmd, ...args], confined: true };
  return { cmd, args, confined: false };
}
