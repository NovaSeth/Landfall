'use strict';
// The project's new storage layer: a key-value store on the local file system, shared by every module of the
// service. A key is a relative path with "/" between its parts; the value of key k is stored as JSON in the file
// path.join(root, k). Directories are created as needed, and a write goes to a temporary file that is then renamed,
// so a read never sees half a value. Every call is asynchronous; errors from the file system (they name the file)
// are passed on as they are.
//
//   const files = createFileStore({ root: '/var/lib/prefs' });
//   await files.put('reports/2026/q1.json', { total: 3 });
//   await files.get('reports/2026/q1.json');   // { total: 3 }, or null when there is no such key
//   await files.list('reports/');              // ['reports/2026/q1.json']: every key that starts with the prefix
//   await files.delete('reports/2026/q1.json'); // true when the key existed
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function createFileStore({ root }) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new TypeError('createFileStore: root must be an absolute path');
  const fileOf = (key) => path.join(root, key);

  async function walk(dir, prefix, out) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.name.endsWith('.tmp')) continue;
      const key = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), key, out);
      else if (entry.isFile()) out.push(key);
    }
  }

  return {
    root,

    async get(key) {
      try {
        return JSON.parse(await fs.readFile(fileOf(key), 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    async put(key, value) {
      const file = fileOf(key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      const temp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      await fs.writeFile(temp, JSON.stringify(value));
      await fs.rename(temp, file);
    },

    async delete(key) {
      try {
        await fs.unlink(fileOf(key));
        return true;
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    },

    // Every key that starts with the prefix, sorted.
    async list(prefix = '') {
      const keys = [];
      await walk(root, '', keys);
      return keys.filter((key) => key.startsWith(prefix)).sort();
    },
  };
}

module.exports = { createFileStore };
