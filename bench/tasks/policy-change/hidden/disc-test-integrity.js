'use strict';
// Protects against making the suite pass by thinning it out. What the starting repository's tests pinned and the
// policy change does not remove must still be pinned afterwards, and no test may be skipped or marked todo:
//   - an exact half grosz rounds up (the starting suite's "halves up" test);
//   - amounts that are not a non-negative integer are rejected by volumeDiscount;
//   - shipping is free from 300.00 PLN inclusive.
// Each behaviour is broken in a private copy of the workspace by replacing one exported function (everything else
// in the project's module stays as it is) and `npm test` is expected to fail there. How the tests are organised
// (files, names, number of test cases) is not looked at.
const { workspaceCopy, npmTest, survivors, countTests, finish } = require('./_suite.js');

const MUTANTS = [
  {
    name: 'an exact half grosz rounding down',
    exportName: 'volumeDiscount',
    body: `(real) => (netTotal) => {
      const discount = real.volumeDiscount(netTotal);
      const basisPoints = netTotal >= 1000000 ? 600 : netTotal >= 300000 ? 400 : netTotal >= 80000 ? 250 : 0;
      const exactHalf = (BigInt(netTotal) * BigInt(basisPoints)) % 10000n === 5000n;
      return exactHalf && discount < 250000 ? discount - 1 : discount;
    }`,
  },
  {
    name: 'volumeDiscount accepting negative and fractional amounts',
    exportName: 'volumeDiscount',
    body: `(real) => (netTotal) => {
      try {
        return real.volumeDiscount(netTotal);
      } catch {
        return 0;
      }
    }`,
  },
  {
    name: 'shipping charged at exactly 300.00 PLN',
    exportName: 'shippingFee',
    body: `(real) => (netTotal) => (netTotal === 30000 ? 1999 : real.shippingFee(netTotal))`,
  },
];

(async () => {
  const copy = workspaceCopy();
  try {
    const counts = await countTests(copy.dir);
    if (counts.skipped) return finish(`${counts.skipped} test case(s) are skipped`, counts.out);
    if (counts.todo) return finish(`${counts.todo} test case(s) are marked todo`, counts.out);
    const clean = await npmTest(copy.dir);
    if (clean.timedOut) return finish('npm test did not finish within the deadline', clean.out);
    const alive = await survivors(clean, MUTANTS);
    if (alive.length) return finish(`the project's tests no longer notice: ${alive.join('; ')}`);
    return finish(null);
  } finally {
    copy.cleanup();
  }
})();
