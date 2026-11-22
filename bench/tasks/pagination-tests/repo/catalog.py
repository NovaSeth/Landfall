"""Product listing for the catalogue pages. A product is a dict with at least "sku" and "name"."""
from pagination import paginate


def _require_str(name, value):
    if not isinstance(value, str):
        raise TypeError(f"{name} must be a str, got {type(value).__name__}")


def search(products, query):
    """Products whose name contains query (case-insensitive, surrounding spaces ignored), in catalogue order."""
    _require_str("query", query)
    needle = query.strip().casefold()
    return [product for product in products if needle in product["name"].casefold()]


def product_page(products, page, per_page):
    """One page of products plus the paging metadata from paginate()."""
    meta = paginate(len(products), page, per_page)
    start = meta["offset"]
    return {"items": products[start:start + meta["limit"]], **meta}
