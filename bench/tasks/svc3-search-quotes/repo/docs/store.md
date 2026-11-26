# The document store

`createStore()` in `src/store.js` has the interface of the database client the service uses in production. Every
method is asynchronous and returns copies.

- `insert(collection, record)` adds a record and resolves to it; a record without `id` gets a random one.
- `find(collection, filter, params = [])` resolves to the records that match `filter`, in insertion order.
- `count(collection, filter, params = [])` resolves to how many records match.

`find` and `count` reject with a `QueryError` when the filter does not parse, when a placeholder has no parameter
or a parameter has no placeholder, or when a parameter is not a string. The error message quotes the filter.

## Filters

```
filter     = or
or         = and { "OR" and }
and        = condition { "AND" condition }
condition  = "NOT" condition | "(" or ")" | field operator value
field      = letter or "_", then letters, digits or "_"
operator   = "=" | "!=" | "CONTAINS" | "STARTS"
value      = string | "?"
string     = "'" { any character but "'" and "\" | "''" | "\" any character } "'"
comment    = "--" up to the end of the line
```

- Keywords are case-insensitive. Whitespace between tokens is ignored, and so is a comment (`--` up to the end of
  the line), which is handy for tagging a query in the slow-query log.
- A string literal is written in single quotes. Inside it, a single quote is written twice or after a backslash, and
  a backslash takes the next character as it is: `'O''Brien'` and `'O\'Brien'` are both the text `O'Brien`, and
  `'C:\\Temp'` is the text `C:\Temp`. This is the same as the production database's default string syntax.
- `?` is a placeholder. The parameters in `params` fill the placeholders from left to right; every parameter must be
  a string. A parameter is always a value, never part of the filter's structure, whatever characters it holds.
- `=` and `!=` compare the field's text exactly. `CONTAINS` and `STARTS` compare case-insensitively. A missing field
  counts as the empty text.

Examples:

```js
await store.find('contacts', "account = 'acct_1' AND name CONTAINS 'smith'");
await store.find('contacts', 'account = ? AND (name CONTAINS ? OR email CONTAINS ?)', [account, q, q]);
await store.count('contacts', "company = 'Ben & Jerry''s' -- duplicate check");
```
