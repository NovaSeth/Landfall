# Workspaces and members

## Workspaces

- `POST /workspaces` `{ name, slug }`: creates a workspace; the creator is its owner. 201
  `{ id, name, slug, url, role, createdAt }` (`url` is `<publicUrl>/w/<slug>`). 409 when the slug is taken.
- `GET /workspaces`: the workspaces the user is a member of. `GET /workspaces/:workspaceId`: one of them.

## Members

A member is `{ userId, name, email, role, joinedAt }`.

| endpoint | who | answers |
| --- | --- | --- |
| `GET /workspaces/:workspaceId/members` | any member | a list |
| `POST /workspaces/:workspaceId/members` `{ userId, role }` | admin, owner | 201 the member; 422 for an unknown user or role; 403 for a role above the caller's (or owner, unless the caller is an owner); 409 when already a member |
| `PATCH /workspaces/:workspaceId/members/:userId` `{ role }` | admin, owner | 200 the member; the same role rules |
| `DELETE /workspaces/:workspaceId/members/:userId` | admin, owner; anyone for themselves | 204 |

A workspace always keeps at least one owner (409 otherwise). Logged as `member.added`, `member.role_changed`,
`member.removed`.
