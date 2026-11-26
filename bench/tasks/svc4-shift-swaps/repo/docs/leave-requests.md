# Leave requests

An employee (or a manager, for their own leave) asks for days off; a manager of the team decides.

```json
{
  "id": "lv_...", "teamId": "red", "requesterId": "u_anna",
  "startDate": "2026-12-21", "endDate": "2026-12-24", "reason": "family",
  "status": "pending", "decidedBy": null, "decidedAt": null, "decisionNote": null,
  "createdAt": "2026-11-02T09:30:00.000Z"
}
```

## Who sees what

A leave request is visible to its requester and to the managers of the requester's team. Everybody else gets 404 for
it and never finds it in a list.

## Statuses

`pending` → `approved` | `rejected` | `cancelled`. Only a `pending` request can change; any action on a request in
another status is 409.

## Routes

| route | who | what |
| --- | --- | --- |
| `POST /leave-requests` | anyone | Body `{ startDate, endDate, reason? }`. `startDate` not before today, `endDate` not before `startDate`. 201 with the request, `status: "pending"`. |
| `GET /leave-requests` | anyone | What the caller may see, newest first. Optional `status` filter. Paged. |
| `GET /leave-requests/:id` | requester, team managers | One request. |
| `POST /leave-requests/:id/approve` | team managers | Optional body `{ note? }`. Sets `status`, `decidedBy`, `decidedAt`, `decisionNote`. 200 with the request. |
| `POST /leave-requests/:id/reject` | team managers | Same as approve. |
| `POST /leave-requests/:id/cancel` | requester | 200 with the request, `status: "cancelled"`. |

A manager never decides their own leave request: that is 403, and another manager of the team has to do it. An
employee who calls approve or reject on their own request gets 403; on a request they cannot see, 404.

Audit actions: `leave_request.created`, `leave_request.approved`, `leave_request.rejected`, `leave_request.cancelled`.
