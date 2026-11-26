# Leave requests

An employee asks for time off; their manager decides.

```json
{ "id": "…", "employeeId": "…", "type": "vacation", "startDate": "2026-12-21", "endDate": "2026-12-31", "days": 11,
  "note": null, "status": "submitted", "createdAt": "…", "updatedAt": "…", "submittedAt": "…",
  "decidedBy": null, "decidedAt": null, "decisionReason": null }
```

- `type`: `vacation`, `sick` or `unpaid`. `note`: optional text.
- `startDate` is today or later; sick leave may start up to 14 days ago. `endDate` is not before `startDate`, and a
  request covers at most 30 days (`days` counts both ends).

## Statuses

```
draft --submit--> submitted --approve--> approved
                            --reject---> rejected
draft, submitted --cancel--> cancelled
```

Only the employee edits (while `draft`), submits and cancels their own request. Only someone who `canDecide`
approves or rejects, and only a `submitted` request. A rejection needs a `reason`, which becomes `decisionReason`;
`decidedBy` and `decidedAt` record who decided and when.

## Endpoints

| endpoint | who | answers |
| --- | --- | --- |
| `POST /leave-requests` `{ type, startDate, endDate, note? }` | any employee, for themselves | 201, a draft |
| `GET /leave-requests?status=&employeeId=` | anyone; lists what they can see | 200, a list |
| `GET /leave-requests/:id` | who can see it | 200 |
| `PATCH /leave-requests/:id` `{ type?, startDate?, endDate?, note? }` | the employee, while draft | 200 |
| `POST /leave-requests/:id/submit` | the employee | 200, `submitted` |
| `POST /leave-requests/:id/approve` | who can decide | 200, `approved` |
| `POST /leave-requests/:id/reject` `{ reason }` | who can decide | 200, `rejected` |
| `POST /leave-requests/:id/cancel` | the employee | 200, `cancelled` |

Logged as `leave_request.created`, `.edited`, `.submitted`, `.approved`, `.rejected`, `.cancelled`.
