"""Paging arithmetic shared by every listing in the shop. The contract is described in README.md."""

MAX_PER_PAGE = 100


def _require_int(name, value):
    # bool is a subclass of int, but True/False as a page number is always a caller bug.
    if type(value) is bool or not isinstance(value, int):
        raise TypeError(f"{name} must be an int, got {type(value).__name__}")


def paginate(total_items, page, per_page):
    """Paging metadata for one page of a listing of total_items items (see README.md)."""
    _require_int("total_items", total_items)
    _require_int("page", page)
    _require_int("per_page", per_page)
    if total_items < 0:
        raise ValueError(f"total_items must not be negative, got {total_items}")

    per_page = max(1, min(MAX_PER_PAGE, per_page))
    pages = max(1, -(-total_items // per_page))  # ceiling division; an empty listing still has one page
    page = max(1, min(page, pages))
    offset = (page - 1) * per_page
    limit = max(0, min(per_page, total_items - offset))
    return {
        "page": page,
        "per_page": per_page,
        "pages": pages,
        "offset": offset,
        "limit": limit,
        "has_prev": page > 1,
        "has_next": page < pages,
    }
