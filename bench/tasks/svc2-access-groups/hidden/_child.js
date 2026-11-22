'use strict';
// Starts hidden/_serve.js in a child process and resolves to { child, port, people, api, stop }. Every request made
// through `api` gives up after timeoutMs and then answers { status: 0, timedOut: true }.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { apiFor } = require('./_svc.js');

function startChild(timeoutMs) {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 10000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (!out.includes('\n')) return;
      clearTimeout(timer);
      const { port, people } = JSON.parse(out.split('\n')[0]);
      resolve({ child, port, people, api: apiFor(port, timeoutMs), stop: () => child.kill('SIGKILL') });
    });
    child.on('exit', (code) => reject(new Error(`the service exited with ${code}`)));
  });
}

module.exports = { startChild };
