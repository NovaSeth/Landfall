# Stock

| route | who | what |
| --- | --- | --- |
| `GET /warehouses/:id/stock/:sku` | any role in the warehouse | `{ warehouse_id, sku, quantity }`; 0 for a catalogue SKU never stocked there, 404 for a SKU not in the catalogue. |
| `GET /warehouses/:id/movements` | any role in the warehouse | The movement ledger of the warehouse, newest first. Optional `sku` filter. Paged. |

Stock itself is only ever changed through the store's `changeStock(warehouseId, sku, delta)`, which is atomic and
refuses (resolves to `null`) a change that would take the quantity below zero.
