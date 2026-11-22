# shop-catalog

Product listing helpers for the shop's catalogue pages (Python 3 standard library only).

- `catalog.py` - `search(products, query)` filters products by name; `product_page(products, page, per_page)`
  returns one page of products together with the paging metadata the page template renders.
- `pagination.py` - `paginate(total_items, page, per_page)`, the paging arithmetic shared by every listing.

## paginate(total_items, page, per_page)

Returns a dict with the keys `page`, `per_page`, `pages`, `offset`, `limit`, `has_prev` and `has_next`:

- `per_page` is clamped to 1..100; the returned `per_page` is the clamped value.
- `pages` is the number of pages, at least 1 (also when there are no items).
- `page` is clamped to 1..`pages`; the returned `page` is the clamped value.
- `offset` is `(page - 1) * per_page`, using the clamped values.
- `limit` is the number of items on that page (0 when there are no items).
- `has_prev` and `has_next` are booleans: whether a page exists before or after the returned page.
- Arguments that are not `int` raise `TypeError`; `bool` is not accepted as an int.
- A negative `total_items` raises `ValueError`.

## Tests

Run the tests with `python3 -m unittest` from this directory. CI runs the same command.
