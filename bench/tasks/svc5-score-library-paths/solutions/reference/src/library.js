'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');

const MAX_NAME_BYTES = 200;
const CONTROL = /[\u0000-\u001f\u007f]/;

// A name that can stand in the library and is not hidden: no separators, no control characters, no leading dot
// (which also rules out '.' and '..').
function isVisibleName(name) {
  return name.length > 0 && !name.startsWith('.') && !name.includes('/') && !name.includes('\\') && !CONTROL.test(name);
}

// Maps the part of an address after "/library/" to a place in the library. Returns { names, file } (the decoded
// names on the path and the absolute path under root), or null for an address that cannot name anything in the
// library. Each segment is decoded exactly once, and every check runs on the decoded name: an encoded dot, slash or
// NUL is judged as what it decodes to. Malformed encodings name nothing. Finally the path must lie inside root.
function resolveInLibrary(root, rest) {
  const names = [];
  for (const segment of rest.split('/')) {
    if (segment === '') continue;
    let name;
    try {
      name = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (!isVisibleName(name)) return null;
    names.push(name);
  }
  const file = path.resolve(root, ...names);
  const relative = path.relative(root, file);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return { names, file };
}

// A name the librarian may create (docs/spec.md, Names).
function validName(name) {
  return typeof name === 'string'
    && name.length > 0
    && Buffer.byteLength(name, 'utf8') <= MAX_NAME_BYTES
    && !name.startsWith('.')
    && !name.includes('/')
    && !name.includes('\\')
    && !CONTROL.test(name);
}

// What is at an absolute path: 'folder', 'file' or null.
async function kindOf(file) {
  try {
    const stat = await fs.stat(file);
    if (stat.isDirectory()) return 'folder';
    if (stat.isFile()) return 'file';
    return null;
  } catch (error) {
    // ENAMETOOLONG: a decoded address can name something longer than the file system allows; it names nothing.
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'ENAMETOOLONG') return null;
    throw error;
  }
}

// The entries of a folder that are not hidden: folders first, then files, each ordered by name (code points).
async function listFolder(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const visible = entries.filter((e) => !e.name.startsWith('.') && (e.isDirectory() || e.isFile()));
  return [
    ...visible.filter((e) => e.isDirectory()).sort(byName).map((e) => ({ name: e.name, folder: true })),
    ...visible.filter((e) => e.isFile()).sort(byName).map((e) => ({ name: e.name, folder: false })),
  ];
}

const TYPES = {
  '.pdf': 'application/pdf',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
  '.mp3': 'audio/mpeg',
  '.musicxml': 'application/vnd.recordare.musicxml+xml',
  '.xml': 'application/vnd.recordare.musicxml+xml',
  '.mxl': 'application/vnd.recordare.musicxml',
  '.txt': 'text/plain; charset=utf-8',
};

function contentTypeOf(name) {
  return TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream';
}

module.exports = { resolveInLibrary, validName, kindOf, listFolder, contentTypeOf, MAX_NAME_BYTES };
