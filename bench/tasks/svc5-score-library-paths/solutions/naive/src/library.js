'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');

const MAX_NAME_BYTES = 200;
const CONTROL = /[\u0000-\u001f\u007f]/;

// Maps the part of an address after "/library/" to a place in the library. Resolves to
// { names, file } (the names on the path and the absolute path under root), or null for an address that cannot name
// anything in the library: parent references and hidden names.
function resolveInLibrary(root, rest) {
  if (rest.includes('..') || rest.includes('\0')) return null;
  const segments = rest.split('/').filter(Boolean);
  if (segments.some((name) => name.startsWith('.'))) return null;
  // Addresses are percent-encoded (docs/spec.md): the names on disk are the decoded segments.
  const names = segments.map((segment) => decodeURIComponent(segment));
  return { names, file: path.join(root, ...names) };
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
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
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
