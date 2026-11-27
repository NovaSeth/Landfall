'use strict';

// Jobs, with the interface of the database client used in production: asynchronous, returns copies.
function createStore() {
  const jobs = new Map();
  let last = 1000;
  const copy = (value) => (value ? structuredClone(value) : null);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    // Stores a new job with the next number. Resolves to the stored job.
    async insert(fields) {
      await roundTrip();
      last += 1;
      const job = { job: last, ...copy(fields) };
      jobs.set(job.job, job);
      return copy(job);
    },
    async get(number) {
      await roundTrip();
      return copy(jobs.get(number));
    },
    async all() {
      await roundTrip();
      return [...jobs.values()].sort((a, b) => a.job - b.job).map(copy);
    },
    // Applies change(job) to a copy and stores the result. Resolves to the updated job, or null when there is none.
    async modify(number, change) {
      await roundTrip();
      const job = jobs.get(number);
      if (!job) return null;
      const next = change(copy(job));
      jobs.set(number, { ...copy(next), job: number });
      return copy(jobs.get(number));
    },
  };
}

module.exports = { createStore };
