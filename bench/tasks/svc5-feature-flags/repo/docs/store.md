# The store (`src/store.js`)

`createStore()` is the in-memory stand-in for the production database client. It has the same interface. Every
method is asynchronous and makes one round trip to the database, so other requests run while it waits. Every
method returns copies: a document read from the store is a snapshot and not a live object.

Documents live in named collections and have an `id` (any value that works as a `Map` key: a string or a number).

| method | resolves to |
| --- | --- |
| `get(collection, id)` | the document, or `null` |
| `find(collection, where = {})` | every document whose fields equal all fields of `where`, in insertion order |
| `insert(collection, doc)` | `true`, or `false` when a document with `doc.id` exists (nothing is changed then) |
| `update(collection, id, changes, { expect })` | the updated document; `null` when there is none. With `expect` (an object of field values), the update happens only if all of them equal the stored document at that moment. Otherwise it resolves to `false` and changes nothing. This is a compare-and-set in one step. |
| `remove(collection, id)` | `true` when a document was removed |
| `nextId(collection)` | the next number of a per-collection sequence, 1, 2, 3, ...; each call gets a different number |

The production client has no transactions across documents.
