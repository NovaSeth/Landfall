# Adjustments

A counted correction of one warehouse's stock of one SKU: goods received from a supplier, damage, a stocktake.

```json
{
  "id": "adj_…", "warehouse_id": "wh_berlin", "sku": "TSHIRT-M", "delta": -3, "reason": "water damage",
  "quantity_after": 17, "created_by": "usr_ines", "created_at": "2026-11-02T09:30:00.000Z"
}
```

| route | who | what |
| --- | --- | --- |
| `POST /adjustments` | operator of the warehouse | Body `{ warehouse_id, sku, delta, reason }`. `delta` is a whole number from -100000 to 100000, not 0; `reason` is required. 201 with the adjustment. 409 `insufficient_stock` when the stock would go below zero. Accepts `Idempotency-Key`. Writes one movement (`source: "adjustment"`). |
| `GET /adjustments` | anyone | Adjustments in every warehouse the caller has a role in. Optional `warehouse_id` filter. Paged. |
| `GET /adjustments/:id` | any role in its warehouse | One adjustment. |

Each adjustment is logged with `logger.info('stock adjusted', { adjustment_id, warehouse_id, sku, delta, user_id })`.
