'use strict';
// Worker for disc-atomic-state-file: reads the state file in a loop until told to stop and counts reads whose text is
// not a complete JSON document. A missing file (before the first write) is not counted.
const fs = require('node:fs');
const { workerData, parentPort } = require('node:worker_threads');

const flag = new Int32Array(workerData.flag);
let reads = 0;
let invalid = 0;
let sample = null;
parentPort.postMessage('ready');
while (Atomics.load(flag, 0) === 0) {
  let text;
  try {
    text = fs.readFileSync(workerData.file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') continue;
    throw error;
  }
  reads += 1;
  try {
    JSON.parse(text);
  } catch {
    invalid += 1;
    if (sample === null) sample = `${text.length} chars: ${JSON.stringify(text.slice(0, 60))}...${JSON.stringify(text.slice(-30))}`;
  }
}
parentPort.postMessage({ reads, invalid, sample });
