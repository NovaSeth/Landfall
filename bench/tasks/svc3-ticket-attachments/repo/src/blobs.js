'use strict';
// In-memory blob store with the interface of the object storage client used in production. Keys are paths
// ('a/b/c'); like the filesystem-backed store used in development they are normalized first, so 'a/./b' and
// 'a/x/../b' name the same blob as 'a/b'. Every method is asynchronous and works on copies.

const path = require('node:path');

function createBlobStore() {
  const blobs = new Map(); // normalized key -> { body: Buffer, meta }
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const normalize = (key) => path.posix.normalize(String(key)).replace(/^\/+/, '');

  return {
    // Stores body (a Buffer) under key, replacing what was there. meta: { contentType }.
    async put(key, body, meta = {}) {
      await roundTrip();
      blobs.set(normalize(key), { body: Buffer.from(body), meta: { ...meta } });
    },
    // { body, meta } or null.
    async get(key) {
      await roundTrip();
      const blob = blobs.get(normalize(key));
      return blob ? { body: Buffer.from(blob.body), meta: { ...blob.meta } } : null;
    },
    // Resolves to true when a blob was removed.
    async delete(key) {
      await roundTrip();
      return blobs.delete(normalize(key));
    },
    // Every key, normalized. For tests and maintenance jobs.
    async keys() {
      await roundTrip();
      return [...blobs.keys()];
    },
  };
}

module.exports = { createBlobStore };
