# Personal access tokens

A user makes tokens for scripts and integrations. A token works like a session in `Authorization: Bearer`.

- `POST /me/tokens` `{ name }`: 201 `{ id, name, createdAt, token }`. This is the only time the token is shown.
- `GET /me/tokens`: the user's tokens, `{ id, name, createdAt }`, never the token.
- `DELETE /me/tokens/:tokenId`: 204; the token stops working at once.

A token is `tsp_` and 32 random bytes, base64url (`lib/secrets.js` `newSecret`). The store keeps only its SHA-256
digest (`digestOf`), and a token is found by its digest. Logs name the token's id (`token.created`, `token.revoked`).
