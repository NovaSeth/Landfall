# Alert rules

A rule watches the readings of one greenhouse. When a reading matches a rule, the greenhouse's growers get an alert
(at most one per rule per hour, docs/conventions.md, "Alerts").

Metrics a reading can carry: `temp` (°C), `humidity` (%), `co2` (ppm), `light` (lux), `soil` (soil moisture, %).
Operators: `<`, `<=`, `>`, `>=`, `==`, `!=`.

## Threshold rules

`{ "name": "Too hot", "metric": "temp", "op": ">", "value": 30 }`: the rule matches a reading whose `temp` is above
30. A reading without that metric does not match. `value` is a number from -1 000 000 to 1 000 000. The alert names
the condition as `temp > 30`.

## Expression rules

Rules that combine readings: `temp > 30 and humidity < 40`. Such a rule has an `expression` instead of `metric`,
`op` and `value`. Expressions are parsed by `src/services/expressions.js` and evaluated on the parsed tree; they are
never run as code.

`{ "name": "Hot and dry", "expression": "temp > 30 and humidity < 40" }`

### Grammar

```
expression  = or
or          = and { "or" and }
and         = not { "and" not }
not         = "not" not | primary
primary     = "(" expression ")" | comparison
comparison  = metric operator number
metric      = "temp" | "humidity" | "co2" | "light" | "soil"
operator    = "<" | "<=" | ">" | ">=" | "==" | "!="
number      = [ "-" ] digit { digit } [ "." digit { digit } ]
```

- Tokens may be separated by spaces; spaces are needed only between words. Keywords and metrics are lower case.
- `not` binds tighter than `and`, which binds tighter than `or`: `not temp > 30 or humidity < 20 and co2 > 900`
  means `(not (temp > 30)) or ((humidity < 20) and (co2 > 900))`.
- A comparison whose metric the reading does not carry is false (so `not temp > 30` is true for a reading without
  `temp`).
- An expression is at most 500 characters long and has at least one comparison. Anything else (an unknown word, a
  missing operand, unbalanced parentheses, a number such as `1e3` or `.5`) is not an expression and is answered 400.

### In the API

- A rule has either `metric`, `op` and `value`, or `expression`, never both and never neither. The rule view has
  every one of these fields; the ones a rule does not use are `null`.
- The expression is kept as it was given; the alert names it as the condition:
  `Greenhouse North: rule "Hot and dry" matched (temp > 30 and humidity < 40) at <time>`.

## Changing a rule

`PATCH` takes the fields of `POST`, each optional, and changes only those given.

- Giving `name` renames the rule.
- A threshold rule can change any of `metric`, `op` and `value`.
- Giving `expression` makes the rule an expression rule (its `metric`, `op` and `value` become
  `null`); `expression` together with any of `metric`, `op`, `value` is answered 400. To make an expression rule a
  threshold rule again, give all three of `metric`, `op` and `value`; giving only some of them to an expression rule
  is answered 400.
