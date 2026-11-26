// Landfall's only state: the gate's log, log.jsonl in the repository's git directory (<git-dir>/landfall/), never in
// the working tree; "landfall stats" summarises it. A read tolerates a missing or broken file, and nothing here follows
// a symbolic link: whoever can write into this directory must not be able to send a read, a write or a removal elsewhere.
import { closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRegular } from './files.mjs';

const LOG_MAX_BYTES = 512 * 1024;
const LEFTOVER_MAX_AGE_MS = 24 * 3600 * 1000;
// A snapshot directory and a temporary file that a killed check left behind; the session records and the receipt of 3.0.0.
const LEFTOVER = /^tmp-|\.tmp$|^session-[\w-]*\.json$|^check\.json$/;
const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// True when the data directory is a real directory (optionally creating it); false for a link in its place.
export function dataDirOk(dataDir, create = false) {
  try {
    if (create) mkdirSync(dataDir, { recursive: true });
    return lstatSync(dataDir).isDirectory();
  } catch {
    return false;
  }
}

function replaceFile(file, text) {
  if (!dataDirOk(dirname(file), true)) throw new Error(`${dirname(file)} is not a directory`);
  const tmp = `${file}.${process.pid}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 }); // exclusive: never written through something left at this name
  renameSync(tmp, file); // atomic: a reader never sees half a file, and a link at the final name is replaced, not followed
}

const logFile = (dataDir) => join(dataDir, 'log.jsonl');

export function logEvent(dataDir, event) {
  try {
    if (!dataDirOk(dataDir, true)) return;
    const file = logFile(dataDir);
    let size = 0;
    try { size = lstatSync(file).size; } catch { /* no log yet */ }
    if (size > LOG_MAX_BYTES) {
      const lines = (readRegular(file, 64 * LOG_MAX_BYTES).text ?? '').split('\n');
      replaceFile(file, lines.slice(Math.floor(lines.length / 2)).join('\n')); // keep the newer half, on whole lines
    }
    // O_NONBLOCK: a FIFO planted at this name fails or opens at once instead of waiting for a reader.
    const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try { writeSync(fd, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`); } finally { closeSync(fd); }
  } catch { /* a log that cannot be written must never break the caller */ }
}

export function readLog(dataDir) {
  if (!dataDirOk(dataDir)) return [];
  return (readRegular(logFile(dataDir), 64 * LOG_MAX_BYTES).text ?? '').split('\n').flatMap((line) => {
    try { const event = JSON.parse(line); return plain(event) ? [event] : []; } catch { return []; }
  });
}

// Removes the leftovers that nothing has touched for a day: a snapshot lasts minutes, so by then no running check owns
// one. Nothing else is removed, and nothing through a link: a linked data directory is left alone, and an entry that is
// a link goes as a link, never what it points to (rmSync follows no link, at the top or further down).
export function pruneLeftovers(dataDir) {
  let names = [];
  try { if (dataDirOk(dataDir)) names = readdirSync(dataDir); } catch { /* nothing to prune */ }
  for (const name of names.filter((n) => LEFTOVER.test(n))) {
    const file = join(dataDir, name);
    try {
      if (Date.now() - lstatSync(file).mtimeMs > LEFTOVER_MAX_AGE_MS) rmSync(file, { recursive: true, force: true });
    } catch { /* removed meanwhile, or not removable now: the next check tries again */ }
  }
}
