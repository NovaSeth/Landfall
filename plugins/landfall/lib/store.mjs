// Landfall's only state: three small files inside the repository's git directory (<git-dir>/landfall/), never in the
// working tree. check.json is the result of the last check; session-<id>.json is the tree a session started from;
// log.jsonl is an append-only record that "landfall stats" summarises. Every read tolerates a missing or broken file.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LOG_MAX_BYTES = 512 * 1024;
const SESSION_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
const safe = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);

export function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

export function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data)}\n`);
  renameSync(tmp, file); // atomic: a reader never sees half a file
}

export const receiptFile = (dataDir) => join(dataDir, 'check.json');
export const sessionFile = (dataDir, sessionId) => join(dataDir, `session-${safe(sessionId)}.json`);

export function logEvent(dataDir, event) {
  try {
    mkdirSync(dataDir, { recursive: true });
    const file = join(dataDir, 'log.jsonl');
    try {
      if (statSync(file).size > LOG_MAX_BYTES) {
        const lines = readFileSync(file, 'utf8').split('\n');
        writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n')); // keep the newer half
      }
    } catch { /* no log yet */ }
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
  } catch { /* a log that cannot be written must never break the caller */ }
}

export function readLog(dataDir) {
  try {
    return readFileSync(join(dataDir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
  } catch {
    return [];
  }
}

export function pruneSessions(dataDir, now = Date.now()) {
  try {
    for (const name of readdirSync(dataDir)) {
      if (!/^session-.*\.json$|\.tmp(\.lock)?$/.test(name)) continue;
      const file = join(dataDir, name);
      if (now - statSync(file).mtimeMs > SESSION_MAX_AGE_MS) rmSync(file, { force: true });
    }
  } catch { /* nothing to prune */ }
}
