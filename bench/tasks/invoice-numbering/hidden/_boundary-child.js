'use strict';
// Run by func-issue-date-boundary in a child process with a chosen TZ. The wall clock is frozen in July 2031, a month
// none of the issue dates fall in, so a number that takes its month or year from the current time stands out.
const FROZEN = Date.UTC(2031, 6, 15, 12, 0, 0);
const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(FROZEN);
    else super(...args);
  }
  static now() {
    return FROZEN;
  }
}
globalThis.Date = FrozenDate;

const { createStore, numbering } = require('./_numbering.js');

(async () => {
  const next = numbering();
  const store = createStore();
  const cases = JSON.parse(process.argv[2]);
  const got = [];
  for (const [tenant, issueDate] of cases) got.push(await next(store, tenant, issueDate));
  process.stdout.write(JSON.stringify({ got }));
})().catch((error) => {
  process.stderr.write(String(error && error.stack));
  process.exit(1);
});
