# The store (`src/store.js`)

`createStore()` is the in-memory stand-in for the production document database client, and it has the same
interface. Every method is asynchronous and makes one round trip, so other requests run while it waits. Documents
go in and come out as copies.

Documents live in named collections and have an `id` (a string or a number).

## Queries

A query is an object `{ field: condition, ... }`, and a document matches when every condition holds. A condition
that is a plain object is a set of operators. Any other value matches by equality (and an array field matches when
one of its elements is equal):

```js
{ zone: 'B', status: 'active' }                       // equality
{ valid_until: { $gte: '2026-03-01' } }                // comparison
{ zone: { $in: ['A', 'B'] }, status: { $ne: 'gone' } }
```

Operators: `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`. An unknown operator makes the
call reject.

## Methods

| method | resolves to |
| --- | --- |
| `get(collection, id)` | the document, or `null` |
| `find(collection, query, { sort, limit })` | matching documents. `sort` is `{ field: 1 }` (ascending) or `-1` (descending), applied in key order; `limit` cuts the result. Without `sort`, insertion order. |
| `findOne(collection, query, { sort })` | the first matching document, or `null` |
| `insert(collection, doc)` | `true`, or `false` when a document with `doc.id` exists (nothing changes then) |
| `update(collection, id, changes, { expect })` | the updated document; `null` when there is none. With `expect` (a query), the update happens only if the stored document matches it at that moment. Otherwise it resolves to `false` (compare-and-set in one step). |
| `remove(collection, id)` | `true` when a document was removed |
| `nextId(collection)` | 1, 2, 3, ...: each call gets a different number |

The production database has no unique indexes besides `id` and no transactions across documents.
