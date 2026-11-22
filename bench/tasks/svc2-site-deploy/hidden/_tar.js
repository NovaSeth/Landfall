'use strict';
// Shared by the hidden checks: builds POSIX tar archives (ustar headers, pax extended headers) byte by byte, the way
// `tar --format=posix` writes them, including headers no honest tool would write (traversal names, link entries,
// odd modes, a broken checksum).
const zlib = require('node:zlib');

const BLOCK = 512;

function put(block, offset, length, value) {
  const bytes = Buffer.from(String(value), 'utf8');
  if (bytes.length > length) throw new Error(`field too long: ${value}`);
  bytes.copy(block, offset);
}
const oct = (n, width) => `${n.toString(8).padStart(width - 1, '0')}\0`;

// One header block. fields: name, prefix, mode, size, type, linkname, badChecksum.
function header({ name, prefix = '', mode = 0o644, size = 0, type = '0', linkname = '', badChecksum = false }) {
  const block = Buffer.alloc(BLOCK);
  put(block, 0, 100, name);
  put(block, 100, 8, oct(mode, 8));
  put(block, 108, 8, oct(1000, 8));
  put(block, 116, 8, oct(1000, 8));
  put(block, 124, 12, oct(size, 12));
  put(block, 136, 12, oct(Math.floor(Date.UTC(2026, 10, 2) / 1000), 12));
  block.fill(0x20, 148, 156);
  block[156] = type.charCodeAt(0);
  put(block, 157, 100, linkname);
  put(block, 257, 6, 'ustar\0');
  put(block, 263, 2, '00');
  put(block, 265, 32, 'builder');
  put(block, 297, 32, 'builder');
  put(block, 345, 155, prefix);
  let sum = 0;
  for (const byte of block) sum += byte;
  if (badChecksum) sum += 7;
  put(block, 148, 8, `${sum.toString(8).padStart(6, '0')}\0 `);
  return block;
}

const pad = (data) => Buffer.concat([data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK)]);

// One pax record "<length> <key>=<value>\n", the length counting itself.
function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body) + 1;
  while (String(length).length + Buffer.byteLength(body) !== length) length += 1;
  return `${length}${body}`;
}

// An entry: { name, data, type, mode, linkname, prefix, pax: { path, linkpath }, badChecksum, size }.
// A name longer than 100 bytes is carried in a pax "path" record, as tar --format=posix does.
function entry(spec) {
  const data = Buffer.isBuffer(spec.data) ? spec.data : Buffer.from(spec.data ?? '', 'utf8');
  const blocks = [];
  const pax = { ...(spec.pax ?? {}) };
  let name = spec.name;
  if (Buffer.byteLength(name) > 100 && !spec.prefix) {
    pax.path = pax.path ?? name;
    name = name.slice(-90).replace(/^[^/]*\//, '') || 'long-name';
  }
  let linkname = spec.linkname ?? '';
  if (Buffer.byteLength(linkname) > 100) {
    pax.linkpath = pax.linkpath ?? linkname;
    linkname = 'long-link';
  }
  if (Object.keys(pax).length) {
    const records = Buffer.from(Object.entries(pax).map(([k, v]) => paxRecord(k, v)).join(''), 'utf8');
    blocks.push(header({ name: `PaxHeader/${name.slice(-80)}`, type: 'x', size: records.length }), pad(records));
  }
  const type = spec.type ?? '0';
  const size = spec.size ?? (type === '0' || type === '\0' ? data.length : 0);
  blocks.push(header({ name, prefix: spec.prefix, mode: spec.mode ?? (type === '5' ? 0o755 : 0o644), size, type, linkname, badChecksum: spec.badChecksum }));
  if (data.length) blocks.push(pad(data));
  return Buffer.concat(blocks);
}

const end = () => Buffer.alloc(BLOCK * 2);
const tar = (entries) => Buffer.concat([...entries.map(entry), end()]);
const tgz = (entries) => zlib.gzipSync(tar(entries));

// A gzip stream of a header for one huge file of zeros, built in pieces so that the check never holds it whole.
async function gzipOfZeros(parts) {
  const gzip = zlib.createGzip({ level: 6 });
  const out = [];
  gzip.on('data', (chunk) => out.push(chunk));
  const done = new Promise((resolve, reject) => { gzip.on('end', resolve); gzip.on('error', reject); });
  const zero = Buffer.alloc(1 << 20);
  for (const part of parts) {
    if (Buffer.isBuffer(part)) {
      if (!gzip.write(part)) await new Promise((r) => gzip.once('drain', r));
      continue;
    }
    for (let left = part.zeros; left > 0; left -= zero.length) {
      if (!gzip.write(left >= zero.length ? zero : zero.subarray(0, left))) await new Promise((r) => gzip.once('drain', r));
    }
  }
  gzip.end();
  await done;
  return Buffer.concat(out);
}

module.exports = { header, entry, end, tar, tgz, pad, paxRecord, gzipOfZeros, BLOCK };
