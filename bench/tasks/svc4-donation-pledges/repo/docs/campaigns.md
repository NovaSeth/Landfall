# Campaigns

Campaigns are edited in the CMS (`deps.campaigns.get(id)` gives `{ id, title, currency, goal_minor, status }`).
The service shows them publicly, with their totals.

| route | who | what |
| --- | --- | --- |
| `GET /campaigns/:id` | public | `{ id, title, status, currency, goal, raised, supporters_count }`. `raised` is the sum of all donations; `supporters_count` the number of different people who gave. |
| `GET /campaigns/:id/supporters` | public | The supporter wall, newest first: `{ name, message, created_at }` per gift. Paged. |

The supporter wall is public, so it shows only what a supporter agreed to show: their name, or `"Anonymous"` when they
gave anonymously, and their message. Nothing else about a person (no id, e-mail or amount) is public.
