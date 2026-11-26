# Donations

A one-off gift by card. The card form of the payment provider turns the card into a `payment_token`; the service
charges it.

| route | who | what |
| --- | --- | --- |
| `POST /campaigns/:id/donations` | signed in | Body `{ amount, payment_token, anonymous?, message? }`. `message` at most 280 characters. The campaign must be open. Charges the card, then records the gift. 201 with the donation. |
| `GET /me/donations` | signed in | The caller's own donations. Paged. |
| `GET /campaigns/:id/donations` | fundraisers | All donations of a campaign, with the donor (`id`, `name`, `email`) and `charge_id`. Paged. |

A donation as donors see it:

```json
{ "id": "don_…", "campaign_id": "spring-2026", "amount": { "value": "25.00", "currency": "EUR" },
  "anonymous": false, "message": "Good luck!", "created_at": "2026-11-02T09:30:00.000Z" }
```

- A declined charge is 402 and nothing is recorded. If the provider cannot be reached, 502.
- If the gift cannot be recorded after the card was charged, the charge is refunded before the request fails: money is
  never taken without a record of it.
- Logged: `donation received` (ids, amount), `payment declined` (ids, decline code), provider failures.
- An anonymous donor is still known to fundraisers; only the public pages hide them (docs/campaigns.md).
