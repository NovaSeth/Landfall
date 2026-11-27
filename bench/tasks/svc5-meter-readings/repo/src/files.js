'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// The project's file store: text files under a root directory, asynchronous. See docs/files.md.
function createFileStore(root) {
  const base = path.resolve(root);
  const where = (name) => path.resolve(base, String(name));

  return {
    root: base,

    // The file's text, or null when there is no such file.
    async read(name) {
      try {
        return await fs.readFile(where(name), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
      }
    },

    // Replaces the file's text (creating parent directories as needed).
    async write(name, text) {
      const file = where(name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text, 'utf8');
    },

    // Moves a file; used for write-then-rename. Replaces `to` if it exists.
    async rename(from, to) {
      await fs.rename(where(from), where(to));
    },

    // The names of the files directly in a directory, or [] when there is none.
    async list(dir) {
      try {
        return (await fs.readdir(where(dir), { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [];
        throw error;
      }
    },
  };
}

module.exports = { createFileStore };
