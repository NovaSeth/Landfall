#!/usr/bin/env node
'use strict';
const readline = require('node:readline');
const { createCounter } = require('./count.js');

function parseArgs(argv) {
  const options = { top: Infinity, ignoreCase: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ignore-case') options.ignoreCase = true;
    else if (arg === '--top') {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n < 1) throw new Error('--top needs a positive whole number');
      options.top = n;
      i += 1;
    } else throw new Error(`unknown option: ${arg}`);
  }
  return options;
}

async function run(argv, { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    stderr.write(`tally: ${err.message}\n`);
    return 2;
  }
  const counter = createCounter({ ignoreCase: options.ignoreCase });
  const lines = readline.createInterface({ input: stdin, crlfDelay: Infinity });
  for await (const line of lines) counter.add(line);
  for (const { line, count } of counter.entries().slice(0, options.top)) stdout.write(`${count}\t${line}\n`);
  return 0;
}

module.exports = { run };

if (require.main === module) {
  run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
