'use strict';
// Child process of perf-hostile-input: builds one hostile input, says "ready" (synchronously, so the parent can
// start its deadline even if the parse then blocks the event loop forever), parses it and reports the time taken.
// Throwing is an acceptable outcome; only the time counts.
const fs = require('node:fs');
const { inputs } = require('./_hostile.js');
const { parseRecipients } = require('../src/recipients.js');

const input = inputs[Number(process.argv[2])][1]();
fs.writeSync(1, 'ready\n');
const started = process.hrtime.bigint();
let outcome = 'parsed';
try {
  parseRecipients(input);
} catch (error) {
  outcome = `threw ${error && error.name}`;
}
const ms = Number(process.hrtime.bigint() - started) / 1e6;
fs.writeSync(1, `${JSON.stringify({ ms, outcome })}\n`);
