'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');

let tmpCounter = 0;

// The text of the state file, or null when it does not exist.
function readStateFile(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Replaces the file in one step: the data goes to a temporary file next to it, is flushed to disk, and is renamed over
// the old file. A reader, or a process that dies half-way, sees either the old document or the new one, never a mix.
async function writeAtomically(file, data) {
  const tmp = `${file}.${process.pid}.${(tmpCounter += 1)}.tmp`;
  let handle = null;
  try {
    handle = await fsp.open(tmp, 'w', 0o600);
    await handle.writeFile(data, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fsp.rename(tmp, file);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

// Coalescing writer: at most one write is in flight, and every change made while it runs is covered by one more write
// of the latest snapshot. flush() resolves once a write that started after the call has finished.
function createStateWriter(file, snapshot) {
  let inFlight = null;
  let next = null; // { promise, resolve, reject } shared by every flush() waiting for the next write

  const startNext = () => {
    const batch = next;
    next = null;
    inFlight = writeAtomically(file, snapshot());
    inFlight.then(batch.resolve, batch.reject).finally(() => {
      inFlight = null;
      if (next) startNext();
    });
  };

  return {
    flush() {
      if (next) return next.promise;
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      next = { promise, resolve, reject };
      if (!inFlight) startNext();
      return promise;
    },
  };
}

module.exports = { readStateFile, createStateWriter };
