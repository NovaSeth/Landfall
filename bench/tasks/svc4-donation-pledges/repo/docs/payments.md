# Payment provider

`deps.payments` is the client of our payment provider. Every method is asynchronous and rejects when the provider
cannot be reached.

| method | what |
| --- | --- |
| `charge({ amount_minor, currency, token, reference })` | Charges a card token. Resolves to `{ id, status: 'succeeded' \| 'declined', decline_code? }`. |
| `refund(chargeId)` | Refunds a charge in full. |
| `createMandate({ iban, account_holder, reference })` | Sets up a SEPA direct-debit mandate. `iban` in electronic format: upper case, no spaces. Resolves to `{ id, status: 'active' \| 'rejected' }`. |
| `cancelMandate(mandateId)` | Ends a mandate: no further debits are collected. |
| `collect(...)` | Used by the monthly collection job, not by the API. |

`reference` is our record id, so that the provider's dashboard can be matched with our records.

The provider does not check account details when a mandate is created; a wrong IBAN only fails weeks later, at the
first debit, and costs a return fee. Check an IBAN before creating a mandate: two letters for the country, two check
digits, 11 to 30 letters and digits (15 to 34 characters in all), and the ISO 7064 mod-97 check (the rearranged
number modulo 97 is 1). People type IBANs with spaces and in lower case; accept that and normalise it.
