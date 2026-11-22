'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { HttpError } = require('./http-util.js');

const BLOB_ID = /^[0-9a-f]{32}$/;

// The bytes of uploaded files. Paths are built only from ids this module generates, never from user input:
//   <storageDir>/blobs/<blobId>     stored files
//   <storageDir>/incoming/<random>  uploads still being received
function createBlobs(storageDir) {
  const blobsDir = path.join(storageDir, 'blobs');
  const incomingDir = path.join(storageDir, 'incoming');
  let ready = null;
  const ensureDirs = () => {
    ready ??= Promise.all([fsp.mkdir(blobsDir, { recursive: true }), fsp.mkdir(incomingDir, { recursive: true })]);
    return ready;
  };
  const blobPath = (blobId) => {
    if (!BLOB_ID.test(blobId)) throw new Error('invalid blob id');
    return path.join(blobsDir, blobId);
  };

  // Streams the request body into a temporary file, counting bytes as they arrive (whether or not the client sent a
  // Content-Length). Resolves to { size, commit, discard }. More than maxBytes rejects with HttpError 413; an aborted
  // request rejects too. On every failure the partial file is removed.
  async function receive(req, maxBytes) {
    await ensureDirs();
    const temp = path.join(incomingDir, crypto.randomBytes(16).toString('hex'));
    const size = await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(temp, { flags: 'wx', mode: 0o600 });
      let received = 0;
      let settled = false;
      const removeTemp = () => fsp.rm(temp, { force: true }).catch(() => {});
      const settle = (error) => {
        if (settled) return;
        settled = true;
        req.removeListener('data', onData);
        if (!error) return resolve(received);
        out.destroy();
        // Remove the file only once the stream has let go of it, so a late open cannot recreate it.
        const done = () => removeTemp().then(() => reject(error));
        if (out.closed) done();
        else out.once('close', done);
      };
      const onData = (chunk) => {
        received += chunk.length;
        if (received > maxBytes) {
          req.pause();
          settle(new HttpError(413, 'file too large', { close: true }));
          return;
        }
        if (!out.write(chunk)) {
          req.pause();
          out.once('drain', () => { if (!settled) req.resume(); });
        }
      };
      req.on('data', onData);
      req.on('end', () => out.end());
      req.on('error', settle);
      req.on('close', () => { if (!req.complete) settle(new HttpError(400, 'upload aborted', { close: true })); });
      out.on('error', settle);
      out.on('finish', () => settle(null));
    });
    return {
      size,
      // Moves the received bytes into place under a fresh blob id.
      async commit() {
        const blobId = crypto.randomBytes(16).toString('hex');
        await fsp.rename(temp, blobPath(blobId));
        return blobId;
      },
      discard: () => fsp.rm(temp, { force: true }),
    };
  }

  return {
    receive,
    open: (blobId) => fs.createReadStream(blobPath(blobId)),
    remove: (blobId) => fsp.rm(blobPath(blobId), { force: true }),
  };
}

module.exports = { createBlobs };
