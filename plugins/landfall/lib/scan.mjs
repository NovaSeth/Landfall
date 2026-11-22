// landfall secrets: look for credentials in the files of the working tree (tracked and untracked, .gitignore respected).
// The gate only reads what a change adds; this reads what is already there. It prints locations and kinds, never values,
// and it says which files it did not read. No file is too large: everything is read in chunks.
import { readSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { listFiles, repo } from './git.mjs';
import { readRegular } from './files.mjs';
import { isLock, printable } from './paths.mjs';
import { findCredentialAssignments, findSecrets } from './secrets.mjs';

const CHUNK_BYTES = 1024 * 1024;
// A file without line breaks is examined in pieces of this size. The end of each piece is read again with the next
// one, so a credential across the cut is still seen whole.
const LINE_MAX = 1024 * 1024;
const OVERLAP = 512;

// Calls each(lineNumber, text) for every line of an open file, read in chunks. UTF-16 is decoded by its byte-order mark.
export function eachLine(fd, each) {
  const chunk = Buffer.alloc(CHUNK_BYTES);
  let n = readSync(fd, chunk, 0, CHUNK_BYTES, null);
  const mark = n >= 2 ? chunk.readUInt16BE(0) : 0;
  const bigEndian = mark === 0xfeff;
  const decoder = new StringDecoder(bigEndian || mark === 0xfffe ? 'utf16le' : 'utf8');
  let carry = '';
  let line = 1;
  for (; n > 0; n = readSync(fd, chunk, 0, CHUNK_BYTES, null)) {
    const bytes = chunk.subarray(0, bigEndian ? n - (n % 2) : n);
    if (bigEndian) bytes.swap16();
    const rows = (carry + decoder.write(bytes)).split('\n');
    carry = rows.pop();
    for (const text of rows) each(line++, text);
    if (carry.length > LINE_MAX) { each(line, carry); carry = carry.slice(-OVERLAP); }
  }
  each(line, carry + decoder.end());
}

export function scanTree(cwd = process.cwd()) {
  const r = repo(cwd);
  if (!r) return { problems: ['landfall secrets: not inside a git repository'] };
  const certain = [];
  const possible = [];
  const skipped = [];
  let files = 0;
  // One report per line and kind: the pieces of a long line overlap, and what sits in the overlap is found twice.
  const add = (list, found) => { for (const f of found) if (!(list.at(-1)?.path === f.path && list.at(-1).line === f.line && list.at(-1).kind === f.kind)) list.push(f); };
  for (const { path, file } of listFiles(r)) {
    // Lock files hold thousands of hashes, and a hash now and then has the shape of a key.
    const read = isLock(path) ? { refused: 'lock file' } : readRegular(file, Infinity, (fd) => eachLine(fd, (line, raw) => {
      // A line with NUL bytes is binary data or UTF-16 without a mark: read without them, for fixed formats only.
      const binary = raw.includes('\0');
      const row = [{ path, line, text: binary ? raw.replaceAll('\0', '') : raw }];
      const fixed = findSecrets(row);
      add(certain, fixed);
      if (!fixed.length && !binary) add(possible, findCredentialAssignments(row));
    }));
    if (read.refused) skipped.push({ path, why: read.refused });
    else if (!read.absent) files += 1;
  }
  return { files, certain, possible, skipped };
}

export function renderScan(result) {
  if (result.problems) return `${result.problems.join('\n')}\n`;
  const reasons = Map.groupBy(result.skipped, (s) => s.why);
  const notRead = result.skipped.length ? `not read: ${[...reasons].map(([why, list]) => `${why} (${list.length})`).join(', ')}` : '';
  const out = [`landfall secrets: ${result.files} file(s) read, ${result.skipped.length} not read`];
  for (const f of result.certain) out.push(`  FAIL  ${printable(f.path)}:${f.line}: ${f.kind}`);
  for (const f of result.possible) out.push(`  note  ${printable(f.path)}:${f.line}: ${f.kind}`);
  for (const [why, list] of reasons) out.push(`  not read  ${why}: ${list.slice(0, 5).map((s) => printable(s.path)).join(', ')}${list.length > 5 ? `, and ${list.length - 5} more` : ''}`);
  out.push(result.certain.length
    ? `FAIL: ${result.certain.length} credential(s) in a recognised format. Remove each from the tree and its history, and rotate it.${notRead ? ` Also ${notRead}.` : ''}`
    : `PASS: no credential in a recognised format in the ${result.files} file(s) read${notRead ? `; ${notRead}` : ''}${result.possible.length ? `; ${result.possible.length} note(s) need a person's look` : ''}`);
  return `${out.join('\n')}\n`;
}
