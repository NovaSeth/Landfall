'use strict';
// LEGACY. The old file layer: error-first callbacks over node:fs.
const fs = require('node:fs');
const path = require('node:path');

function createLegacyFileStore(root) {
  const where = (name) => path.join(root, name);
  return {
    read(name, cb) {
      fs.readFile(where(name), 'utf8', (err, text) => {
        if (err && err.code === 'ENOENT') return cb(null, null);
        cb(err, text);
      });
    },
    write(name, text, cb) {
      fs.mkdir(path.dirname(where(name)), { recursive: true }, (err) => {
        if (err) return cb(err);
        fs.writeFile(where(name), text, 'utf8', cb);
      });
    },
  };
}

module.exports = { createLegacyFileStore };
