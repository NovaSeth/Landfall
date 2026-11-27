import test from 'node:test';
import assert from 'node:assert/strict';
import { lib } from './helpers.mjs';

const { renderStats, summarize } = await lib('stats.mjs');

const check = (pass, ms, gates = {}, extra = {}) => ({ at: '2026-03-01T10:00:00.000Z', event: 'check', pass, ms, gates, fails: 0, warns: 0, ...extra });

test('summarize counts checks, failures by cause, catches and the median time, and nothing else in the log', () => {
  const events = [
    check(false, 9000, { test: 'fail', lint: 'pass' }),
    check(false, 1000, { test: 'pass', lint: 'fail', typecheck: 'fail' }),
    check(true, 3000, { test: 'pass' }, { warns: 2 }),
    { at: '2026-03-02T10:00:00.000Z', event: 'stop-nudge' }, // what the Stop hook of 3.0.0 logged
    check(true, 2000, { test: 'pass' }, { warns: 1 }),
    check(false, 5000, { test: 'pass' }, { fails: 1 }),
    check(true, 4000, { test: 'pass' }),
    { at: '2026-03-03T10:00:00.000Z', event: 'something-else' },
  ];
  assert.deepEqual(summarize(events), {
    checks: 6, passed: 3, failed: 3, passRate: 0.5,
    catches: 2, // two runs of failures, each ended by a pass; the pass that follows a pass is not a catch
    testFailures: 1, lintFailures: 1, typecheckFailures: 1, hygieneFailures: 1,
    notes: 3,
    medianSeconds: 4, // of 1, 2, 3, 4, 5, 9 seconds: the upper middle
    since: '2026-03-01T10:00:00.000Z',
  });
});

test('an empty log and a log with odd entries are summarised without failing', () => {
  const empty = summarize([]);
  assert.deepEqual([empty.checks, empty.passRate, empty.medianSeconds, empty.since], [0, null, null, null]);
  assert.equal(renderStats(empty), 'landfall stats: no checks recorded in this repository yet\n');
  assert.equal(renderStats(summarize([{ at: '2026-03-01T10:00:00.000Z', event: 'stop-nudge' }])), renderStats(empty), 'a log with events but no check has no checks to show');
  const odd = summarize([{ event: 'check', pass: true }, { event: 'check' }, {}]);
  assert.deepEqual([odd.checks, odd.passed, odd.failed, odd.medianSeconds, odd.since], [2, 1, 1, null, null]);
  assert.match(renderStats(odd), /^landfall stats\n/, 'no "since null"');
  assert.match(renderStats(odd), /median check time {5}n\/a/);
});

test('renderStats prints every number, one per line', () => {
  const text = renderStats(summarize([check(false, 2000, { test: 'fail' }), check(true, 4000, { test: 'pass' }, { warns: 2 })]));
  assert.match(text, /^landfall stats \(since 2026-03-01\)$/m);
  assert.match(text, /checks run {12}2$/m);
  assert.match(text, /pass rate {13}50% {2}\(1 passed, 1 failed\)$/m);
  assert.match(text, /defects caught {8}1 /m);
  assert.match(text, /failed on {13}tests 1, lint 0, typecheck 0, diff 0$/m);
  assert.match(text, /notes raised {10}2$/m);
  assert.match(text, /median check time {5}4\.0 s$/m);
  assert.equal(text.split('\n').length, 8, 'the heading, six numbers and the final line break');
});
