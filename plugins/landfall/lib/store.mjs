// Landfall's only state: small files inside the repository's git directory (<git-dir>/landfall/), never in the working
// tree. check.json is the receipt of the last check; session-<id>.json is where a session started; log.jsonl is an
// append-only record that "landfall stats" summarises. Every read tolerates a missing or broken file, and nothing here
// follows a symbolic link: whoever can write into this directory must not be able to send a read or a write elsewhere.
import { closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readRegular } from './files.mjs';

const STATE_MAX_BYTES = 64 * 1024;
const LOG_MAX_BYTES = 512 * 1024;
const SESSION_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const safe = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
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

// A plain object, or null.
export function readJson(file) {
  if (!dataDirOk(dirname(file))) return null;
  try {
    const data = JSON.parse(readRegular(file, STATE_MAX_BYTES).text);
    return plain(data) ? data : null;
  } catch {
    return null;
  }
}

function replaceFile(file, text) {
  if (!dataDirOk(dirname(file), true)) throw new Error(`${dirname(file)} is not a directory`);
  const tmp = `${file}.${process.pid}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 }); // exclusive: never written through something left at this name
  renameSync(tmp, file); // atomic: a reader never sees half a file, and a link at the final name is replaced, not followed
}

export const writeJson = (file, data) => replaceFile(file, `${JSON.stringify(data)}\n`);
export const receiptFile = (dataDir) => join(dataDir, 'check.json');
export const sessionFile = (dataDir, sessionId) => join(dataDir, `session-${safe(sessionId)}.json`);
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

// Removes session records and leftover temporary files that nobody has touched for two weeks. Nothing else is removed.
export function pruneSessions(dataDir, now = Date.now()) {
  try {
    if (!dataDirOk(dataDir)) return;
    for (const name of readdirSync(dataDir)) {
      if (!/^session-.*\.json$|^tmp-|\.tmp$/.test(name)) continue;
      const file = join(dataDir, name);
      if (now - lstatSync(file).mtimeMs > SESSION_MAX_AGE_MS) rmSync(file, { force: true, recursive: true });
    }
  } catch { /* nothing to prune */ }
}
