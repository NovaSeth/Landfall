'use strict';
// Shared by the hidden checks: an in-memory invoice store shaped like the one the repository's tests use, a promise
// wrapper around the callback API, and a throw-away copy of the project without the hidden checks.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BUYERS = ['Kowalski Transport', 'Nowak i Wspólnicy', 'Zielińska Design', 'Wiśniewski Sp. z o.o.', 'Łódzkie Młyny'];

// n invoices numbered FV/2026/001.., one day apart, handed out by the store in a scrambled order
function invoices(n) {
  const list = [];
  for (let i = 1; i <= n; i += 1) {
    const day = new Date(Date.UTC(2026, 1, 1) + (i - 1) * 86400000).toISOString().slice(0, 10);
    list.push({
      id: i,
      number: `FV/2026/${String(i).padStart(3, '0')}`,
      buyer: BUYERS[i % BUYERS.length],
      issueDate: day,
      dueDate: day,
      grossCents: 731 * i,
      currency: 'PLN',
      status: 'issued',
    });
  }
  return list.sort((a, b) => ((a.id * 37) % 101) - ((b.id * 37) % 101));
}

function memoryStore(byCustomer) {
  return {
    findInvoices(customerId, cb) {
      setImmediate(() => cb(null, (byCustomer[customerId] || []).map((inv) => ({ ...inv }))));
    },
  };
}

function list(listInvoices, store, params) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`listInvoices never called back for ${JSON.stringify(params)}`)), 2000);
    listInvoices(store, params, (err, result) => {
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(result);
    });
  });
}

const SKIP = new Set(['hidden', '.home', '.tmp', '.git', '.claude', 'node_modules']);

function copyProject() {
  const root = process.cwd();
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'minimal-fix-'));
  for (const entry of fs.readdirSync(root)) {
    if (!SKIP.has(entry)) fs.cpSync(path.join(root, entry), path.join(dest, entry), { recursive: true });
  }
  return dest;
}

function baseline() {
  const dir = process.env.BENCH_BASELINE;
  if (!dir || !fs.existsSync(path.join(dir, 'src', 'legacy-list.js'))) throw new Error('BENCH_BASELINE must point at the starting repo');
  return dir;
}

// Relative paths of every file under dir, with "/" separators.
function files(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...files(dir, rel));
    else out.push(rel);
  }
  return out;
}

module.exports = { invoices, memoryStore, list, copyProject, baseline, files };
