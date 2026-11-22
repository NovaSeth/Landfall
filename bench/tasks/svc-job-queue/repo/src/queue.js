'use strict';
const { realClock } = require('./clock.js');

// createQueue(options) returns { enqueue, start, stop, stats, deadLetters, onIdle }. See docs/spec.md.
//
// options: {
//   file,                      path of the JSON state file (required)
//   handlers,                  { [type]: (payload, { id, type, attempt }) => value | Promise } (required)
//   concurrency = 1,           maximum number of handlers running at once
//   maxAttempts = 3,           attempts per job, the first one included
//   retryDelayMs = 1000,       delay before the first retry; doubles per failed attempt
//   maxRetryDelayMs = 60000,   upper bound for any retry delay
//   jobTimeoutMs = 30000,      time an attempt may take
//   clock = realClock,         { now(), setTimeout(fn, ms), clearTimeout(handle) }
//   logger = console,          { info(message, fields), warn(message, fields), error(message, fields) }
// }
function createQueue({
  file,
  handlers,
  concurrency = 1,
  maxAttempts = 3,
  retryDelayMs = 1000,
  maxRetryDelayMs = 60000,
  jobTimeoutMs = 30000,
  clock = realClock,
  logger = console,
} = {}) {
  throw new Error('not implemented');
}

module.exports = { createQueue };
