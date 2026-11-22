'use strict';
// CWE-362 and the stated rule "a separate sequence for every tenant, starting again every month": when calls for
// several tenants and months (including the same month of another year) arrive interleaved and at the same time,
// every tenant-month must get its own complete sequence 1..n, with the month and year of its own issue date.
const test = require('node:test');
const assert = require('node:assert');
const { createStore, numbering, expectedNumbers, bySequence } = require('./_numbering.js');

const TENANTS = ['acme', 'zolw-sklep', 'kowalski-i-syn'];
const MONTHS = [['2026', '03'], ['2026', '04'], ['2027', '03']];
const PER_GROUP = 15;

test('interleaved simultaneous calls keep tenants and months independent', async () => {
  const next = numbering();
  const store = createStore();
  const jobs = [];
  for (let i = 0; i < PER_GROUP; i += 1) {
    for (const tenant of TENANTS) {
      for (const [year, month] of MONTHS) jobs.push({ tenant, year, month, day: String(1 + ((i * 7) % 28)).padStart(2, '0') });
    }
  }
  // A fixed shuffle, so the interleaving is the same on every run.
  let seed = 7;
  for (let i = jobs.length - 1; i > 0; i -= 1) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = seed % (i + 1);
    [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
  }
  const got = await Promise.all(jobs.map((job) => next(store, job.tenant, `${job.year}-${job.month}-${job.day}`)));
  for (const tenant of TENANTS) {
    for (const [year, month] of MONTHS) {
      const numbers = got.filter((_, k) => jobs[k].tenant === tenant && jobs[k].year === year && jobs[k].month === month);
      assert.deepStrictEqual(bySequence(numbers), expectedNumbers(1, PER_GROUP, month, year), `${tenant} ${year}-${month}`);
    }
  }
});
