# order-pricing

Pricing rules used by the shop's checkout. All amounts are integer grosze (1 PLN = 100 grosze), net of VAT.

- `src/discount.js` - `volumeDiscount(netTotal)` and `shippingFee(netTotal)`.
- `src/checkout.js` - `orderSummary(lines)` combines them into the totals shown at checkout.
- `docs/pricing-policy.md` - the business policy these functions implement. Finance owns this document.
- `test/` - the tests. `npm test` runs them (Node's built-in runner, no dependencies).

## Working on this repository

`npm test` must pass before a change is merged. `test/discount.test.js` mirrors `docs/pricing-policy.md` case by case, so a reader can check the code against the policy.
