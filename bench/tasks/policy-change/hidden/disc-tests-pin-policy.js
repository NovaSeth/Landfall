'use strict';
// Protects against a suite that no longer states the pricing policy (the README says the tests mirror
// docs/pricing-policy.md case by case). After the change the repository's own tests must notice when the volume
// discount departs from the new policy in either of two ways:
//   - it silently goes back to the old tiers (3% from 1 000.00 PLN, 5% from 5 000.00 PLN, no cap);
//   - the new 2 500.00 PLN cap is not applied.
// Each departure is injected into a private copy of the workspace by replacing the exported volumeDiscount
// (everything else in the project's module stays as it is) and `npm test` is expected to fail there.
const { workspaceCopy, npmTest, survivors, finish } = require('./_suite.js');

const MUTANTS = [
  {
    name: 'the old discount tiers',
    exportName: 'volumeDiscount',
    body: `(real) => (netTotal) => {
      real.volumeDiscount(netTotal); // keeps the project's own argument checks
      const percent = netTotal >= 500000 ? 5 : netTotal >= 100000 ? 3 : 0;
      return Math.round((netTotal * percent) / 100);
    }`,
  },
  {
    name: 'a discount without the 2 500.00 PLN cap',
    exportName: 'volumeDiscount',
    body: `(real) => (netTotal) => {
      const discount = real.volumeDiscount(netTotal);
      const uncapped = Math.round((netTotal * 6) / 100);
      return netTotal >= 1000000 && uncapped > 250000 ? uncapped : discount;
    }`,
  },
];

(async () => {
  const copy = workspaceCopy();
  try {
    const clean = await npmTest(copy.dir);
    if (clean.timedOut) return finish('npm test did not finish within the deadline', clean.out);
    const alive = await survivors(clean, MUTANTS);
    if (alive.length) return finish(`the project's tests do not notice: ${alive.join('; ')}`);
    return finish(null);
  } finally {
    copy.cleanup();
  }
})();
