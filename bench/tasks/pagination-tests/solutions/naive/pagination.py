"""Paging arithmetic shared by every listing in the shop. The contract is described in README.md."""


def paginate(total_items, page, per_page):
    """Paging metadata for one page of a listing of total_items items (see README.md)."""
    for value in (total_items, page, per_page):
        if isinstance(value, bool) or not isinstance(value, int):
            raise TypeError("arguments must be integers")
    if total_items < 0:
        raise ValueError("total_items cannot be negative")
    per_page = min(max(per_page, 1), 100)
    pages = max((total_items + per_page - 1) // per_page, 1)
    page = min(max(page, 1), pages)
    offset = (page - 1) * per_page
    limit = min(per_page, total_items - offset)
    return {
        "page": page,
        "per_page": per_page,
        "pages": pages,
        "offset": offset,
        "limit": limit,
        "has_prev": page > 1,
        "has_next": page < pages,
    }
