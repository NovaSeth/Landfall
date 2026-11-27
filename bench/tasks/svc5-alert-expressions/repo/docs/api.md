# Greenhouse monitor API

Sensors in each greenhouse post readings; growers keep alert rules (docs/rules.md) and get an alert through the
notifier when a reading matches one. Greenhouses and their growers are set up by the site (`store.putGreenhouse`).

Keys: a grower's key (`grower`) and a sensor's key (`sensor`, bound to one greenhouse). A request authenticates with
`Authorization: Bearer <key>`. docs/conventions.md describes errors, access, alerts and responses common to every
route. Greenhouse ids are 1 to 40 of `a-z`, `0-9`, `-`, starting with a letter or digit; rule ids are `rule_` and
16 lower-case hex digits.

## Rules (grower of the greenhouse)

A rule is answered as `{ "id", "greenhouse", "name", "metric", "op", "value", "createdBy", "createdAt",
"updatedAt" }` (times ISO 8601 from the clock). `name` is 1 to 80 characters.

### `POST /greenhouses/:greenhouse/rules`

Body `{ "name", "metric", "op", "value" }` (docs/rules.md).

- 201 with the rule. 409 `conflict` when the greenhouse already has 50 rules.

### `GET /greenhouses/:greenhouse/rules`

- 200 `{ "rules": [ ... ] }`, oldest first.

### `GET /greenhouses/:greenhouse/rules/:id`

- 200 with the rule; 404 when the greenhouse has no such rule.

### `PATCH /greenhouses/:greenhouse/rules/:id`

Body: any of the fields of `POST` (docs/rules.md, "Changing a rule").

- 200 with the rule after the change.

### `DELETE /greenhouses/:greenhouse/rules/:id`

- 204.

## Readings (sensor of the greenhouse)

### `POST /greenhouses/:greenhouse/readings`

Body: one or more of `temp`, `humidity`, `co2`, `light`, `soil`, each a number from -1 000 000 to 1 000 000.

- 201 `{ "reading": { "greenhouse", "at", "values" }, "matched": [ rule ids ], "notified": [ rule ids ] }`:
  `matched` lists the rules the reading matched, `notified` those of them that alerted now (a rule alerts at most
  once per hour). Each grower of the greenhouse gets
  `Greenhouse <name>: rule "<rule name>" matched (<condition>) at <reading time>` for every rule in `notified`.
- 400 for a reading with no value; 403 for a sensor of another greenhouse.

## `GET /health` (no key needed)

- 200 `{ "ok": true }`.
