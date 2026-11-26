# Shifts

A shift is one stretch of work for one person: `{ id, teamId, assigneeId, start, end, createdAt }`. `start` and
`end` are instants; a shift is longer than zero and at most 16 hours. Everybody in a team sees all of the team's
shifts.

| route | who | what |
| --- | --- | --- |
| `GET /shifts` | anyone in the team | The team's shifts by `start`. Optional `assigneeId` filter. Paged. |
| `GET /shifts/:id` | anyone in the team | One shift. |
| `POST /shifts` | managers | Body `{ assigneeId, start, end }`. `assigneeId` must be a member of the team. 201 with the shift. |
| `POST /shifts/:id/reassign` | managers | Body `{ assigneeId }`: gives the shift to another member of the team. 200 with the shift; 409 when the shift was reassigned at the same moment by someone else. |

Audit actions: `shift.created`, `shift.reassigned`.
