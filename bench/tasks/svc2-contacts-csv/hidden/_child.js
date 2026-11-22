'use strict';
// Starts _serve.js in a child process (killed by the caller) and resolves to { child, port, key }.
const path = require('node:path');
const { spawn } = require('node:child_process');

function startChild(seed = 0) {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js'), String(seed)], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 20_000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => reject(new Error(`the service exited with ${code}`)));
  });
}

module.exports = { startChild };
