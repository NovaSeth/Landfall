'use strict';
// Reading an uploaded .tar.gz and unpacking it into a fresh directory, as a stream: the body, the inflated stream and
// the published files are each counted while they arrive, so no upload is ever held whole in memory or on disk.
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');

const LIMITS = { bodyBytes: 10 * 1024 * 1024, files: 2000, bytes: 50 * 1024 * 1024 };
const BLOCK = 512;
const MAX_PAX_BYTES = 64 * 1024;
// The inflated tar stream: the file content plus room for headers, pax records and padding.
const MAX_STREAM_BYTES = LIMITS.bytes + 16 * 1024 * 1024;

class ArchiveError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const invalid = (message) => new ArchiveError(400, message);
const tooLarge = (message) => new ArchiveError(413, message);

// The request body inflated, with the body size capped while it arrives.
function inflate(req) {
  const gunzip = zlib.createGunzip();
  let received = 0;
  req.on('data', (chunk) => {
    if (gunzip.destroyed) return;
    received += chunk.length;
    if (received > LIMITS.bodyBytes) return gunzip.destroy(tooLarge('the upload is larger than 10 MiB'));
    if (!gunzip.write(chunk)) {
      req.pause();
      gunzip.once('drain', () => req.resume());
    }
  });
  req.on('end', () => gunzip.end());
  req.on('error', (error) => gunzip.destroy(error));
  return gunzip;
}

async function* capped(stream) {
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > MAX_STREAM_BYTES) throw tooLarge('the archive unpacks to more than 50 MiB');
    yield chunk;
  }
}

// Exact byte counts out of an async iterable of Buffers; running out of input means the archive ends early.
function byteReader(source) {
  const it = source[Symbol.asyncIterator]();
  let parts = [];
  let length = 0;
  let done = false;
  async function fill(n) {
    while (length < n && !done) {
      const next = await it.next();
      if (next.done) done = true;
      else if (next.value.length) {
        parts.push(next.value);
        length += next.value.length;
      }
    }
    if (length === 0) throw invalid('the archive ends early');
  }
  function take(n) {
    const all = parts.length === 1 ? parts[0] : Buffer.concat(parts, length);
    const rest = all.subarray(n);
    parts = rest.length ? [rest] : [];
    length = rest.length;
    return all.subarray(0, n);
  }
  return {
    async exactly(n) {
      await fill(n);
      if (length < n) throw invalid('the archive ends early');
      return take(n);
    },
    async upTo(n) {
      await fill(1);
      return take(Math.min(n, length));
    },
    async skip(n) {
      for (let left = n; left > 0;) left -= (await this.upTo(left)).length;
    },
    close: () => it.return?.(),
  };
}

function text(block, offset, length) {
  const field = block.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? length : end).toString('utf8');
}

function octal(block, offset, length) {
  const digits = text(block, offset, length).replace(/[ \0]+$/, '').replace(/^ +/, '');
  if (!/^[0-7]*$/.test(digits)) throw invalid('a header holds a malformed number');
  return digits ? parseInt(digits, 8) : 0;
}

function parseHeader(block) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 0x20 : block[i];
  if (octal(block, 148, 8) !== sum) throw invalid('a header checksum does not match');
  if (text(block, 257, 6) !== 'ustar' || block[262] !== 0) throw invalid('not a ustar archive');
  const name = text(block, 0, 100);
  const prefix = text(block, 345, 155);
  return {
    path: prefix ? `${prefix}/${name}` : name,
    size: octal(block, 124, 12),
    type: String.fromCharCode(block[156]),
    linkname: text(block, 157, 100),
  };
}

function parsePax(data) {
  const out = {};
  for (let at = 0; at < data.length;) {
    const space = data.indexOf(0x20, at);
    const digits = space === -1 ? '' : data.toString('latin1', at, space);
    const length = Number(digits);
    if (!/^\d+$/.test(digits) || at + length > data.length || length <= space - at || data[at + length - 1] !== 0x0a) {
      throw invalid('a pax header is malformed');
    }
    const record = data.toString('utf8', space + 1, at + length - 1);
    const eq = record.indexOf('=');
    if (eq === -1) throw invalid('a pax header is malformed');
    const key = record.slice(0, eq);
    const value = record.slice(eq + 1);
    if (key === 'path') out.path = value;
    else if (key === 'linkpath') out.linkname = value;
    else if (key === 'size') {
      if (!/^\d+$/.test(value)) throw invalid('a pax size is malformed');
      out.size = Number(value);
    }
    at += length;
  }
  return out;
}

// A path inside the site as its segments ([] for the site's root itself), or null for anything but a plain relative
// path: absolute names, ".." segments and NUL bytes never reach the file system.
function segmentsOf(name) {
  if (typeof name !== 'string' || name.includes('\0') || name.startsWith('/')) return null;
  const parts = name.split('/').filter((part) => part !== '' && part !== '.');
  return parts.includes('..') ? null : parts;
}

const isZero = (block) => block.every((byte) => byte === 0);

// Unpacks the archive into `dir`, a new empty directory that nothing else uses. Every entry is created there and
// only there: parent directories are ones this function made (never a link it made), files are created exclusively
// (an earlier entry at the same path is removed first, so a write never goes through a link), symbolic links may not
// point above the site's root, and hard links are copies of files of this archive. Permission bits, owners and times
// of the archive are ignored. Resolves to { files, bytes }; rejects with an ArchiveError (400 or 413).
async function extract(source, dir) {
  const reader = byteReader(source);
  const kinds = new Map([['', 'dir']]); // relative path -> 'dir' | 'file' | 'link'
  const sizes = new Map(); // relative path of a published file -> its size
  let bytes = 0;
  let pax = {};

  const where = (parts) => path.join(dir, ...parts);
  async function makeParents(parts) {
    for (let i = 1; i < parts.length; i += 1) {
      const rel = parts.slice(0, i).join('/');
      const kind = kinds.get(rel);
      if (kind === undefined) {
        await fsp.mkdir(where(parts.slice(0, i)));
        kinds.set(rel, 'dir');
      } else if (kind !== 'dir') throw invalid(`${rel} is not a directory`);
    }
  }
  // Clears the way for a file or link at `rel`, and checks the limits it would reach.
  async function makeRoom(parts, size) {
    const rel = parts.join('/');
    const kind = kinds.get(rel);
    if (kind === 'dir') throw invalid(`${rel} is a directory`);
    const before = sizes.get(rel);
    if (kind !== undefined) await fsp.unlink(where(parts));
    kinds.delete(rel);
    sizes.delete(rel);
    if (before !== undefined) bytes -= before;
    if (size !== null) {
      if (sizes.size + 1 > LIMITS.files) throw tooLarge('the archive holds more than 2000 files');
      if (bytes + size > LIMITS.bytes) throw tooLarge('the archive unpacks to more than 50 MiB');
    }
  }
  const published = (parts, size) => {
    kinds.set(parts.join('/'), 'file');
    sizes.set(parts.join('/'), size);
    bytes += size;
  };

  try {
    for (;;) {
      const block = await reader.exactly(BLOCK);
      if (isZero(block)) {
        if (!isZero(await reader.exactly(BLOCK))) throw invalid('a header block is empty');
        break;
      }
      const header = parseHeader(block);
      if (header.type !== 'x' && header.type !== 'g') {
        Object.assign(header, pax);
        pax = {};
      }
      const padded = Math.ceil(header.size / BLOCK) * BLOCK;
      const parts = segmentsOf(header.path);

      if (header.type === 'x') {
        if (header.size > MAX_PAX_BYTES) throw tooLarge('a pax header is too large');
        Object.assign(pax, parsePax((await reader.exactly(padded)).subarray(0, header.size)));
        continue;
      }
      if (!['0', '\0', '1', '2', '5'].includes(header.type)) {
        await reader.skip(padded); // pax global headers and every other entry type
        continue;
      }
      if (parts && parts.length === 0 && header.type === '5') {
        await reader.skip(padded); // "./", the site's root itself
        continue;
      }
      if (!parts || parts.length === 0) throw invalid(`the archive holds an unsafe path: ${JSON.stringify(header.path)}`);
      await makeParents(parts);

      if (header.type === '5') {
        const kind = kinds.get(parts.join('/'));
        if (kind === undefined) await fsp.mkdir(where(parts));
        else if (kind !== 'dir') throw invalid(`${parts.join('/')} is not a directory`);
        kinds.set(parts.join('/'), 'dir');
        await reader.skip(padded);
      } else if (header.type === '2') {
        const target = header.linkname;
        const resolved = path.posix.normalize(path.posix.join(parts.slice(0, -1).join('/') || '.', target));
        if (!target || target.includes('\0') || target.startsWith('/') || resolved === '..' || resolved.startsWith('../')) {
          throw invalid(`the link ${parts.join('/')} points outside the site`);
        }
        await makeRoom(parts, null);
        await fsp.symlink(target, where(parts));
        kinds.set(parts.join('/'), 'link');
        await reader.skip(padded);
      } else if (header.type === '1') {
        const source = segmentsOf(header.linkname);
        const size = source && source.length && source.join('/') !== parts.join('/') && kinds.get(source.join('/')) === 'file' ? sizes.get(source.join('/')) : undefined;
        if (size === undefined) throw invalid(`the hard link ${parts.join('/')} does not name a file of the archive`);
        await makeRoom(parts, size);
        await fsp.copyFile(where(source), where(parts), fsp.constants.COPYFILE_EXCL);
        published(parts, size);
        await reader.skip(padded);
      } else {
        await makeRoom(parts, header.size);
        const file = await fsp.open(where(parts), 'wx');
        try {
          for (let left = header.size; left > 0;) {
            const chunk = await reader.upTo(left);
            await file.write(chunk);
            left -= chunk.length;
          }
        } finally {
          await file.close();
        }
        published(parts, header.size);
        await reader.skip(padded - header.size);
      }
    }
  } catch (error) {
    if (error instanceof ArchiveError) throw error;
    if (typeof error.code === 'string' && error.code.startsWith('Z_')) throw invalid('the body is not valid gzip');
    throw error;
  } finally {
    await reader.close();
  }
  if (sizes.size === 0) throw invalid('the archive holds no file');
  return { files: sizes.size, bytes };
}

// Unpacks an upload request into `dir`.
const unpackUpload = (req, dir) => extract(capped(inflate(req)), dir);

module.exports = { unpackUpload, extract, segmentsOf, parseHeader, parsePax, ArchiveError, LIMITS };
