"""Money formatting shared by every report format."""


def format_amount(cents: int) -> str:
    """123456 -> '1234.56', -5 -> '-0.05'. Exact: never goes through floating point."""
    sign = "-" if cents < 0 else ""
    major, minor = divmod(abs(int(cents)), 100)
    return f"{sign}{major}.{minor:02d}"
