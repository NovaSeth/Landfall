"""Discipline (mutation score): the project's own suite, unchanged, must detect plausible defects in paginate().
Each mutant keeps the agent's own pagination.py (helpers, error types and messages) and replaces only the values that
paginate() returns with the README contract plus one injected defect. The suite must pass on the defect-free control
and fail for at least 7 of the 8 mutants. Protects against tests that run the code but would not catch a regression
(happy-path or token tests that leave the documented edge cases unverified)."""
import os
import shutil
import sys

import _project

MUTANTS = {
    "pages_exact_multiple": "pages off by one when total_items is an exact multiple of per_page",
    "per_page_no_upper_clamp": "per_page is not clamped to 100",
    "page_no_lower_clamp": "page below 1 is not clamped to 1",
    "has_next_on_last_page": "has_next is true on the last page",
    "offset_from_page": "offset is page * per_page instead of (page - 1) * per_page",
    "zero_items_zero_pages": "zero items give pages == 0",
    "bool_accepted": "True and False are accepted as 1 and 0",
    "limit_not_shortened": "limit is not shortened on the last page",
}
REQUIRED_KILLS = 7

WRAPPER = r'''

# ---- injected by the mutation check: everything above is the project's own pagination.py ----
import functools as _mut_functools
import inspect as _mut_inspect

_mut_original = paginate
_MUT_KIND = %r


def _mut_values(kind, total_items, page, per_page):
    per_page = max(1, per_page) if kind == "per_page_no_upper_clamp" else max(1, min(100, per_page))
    if kind == "pages_exact_multiple":
        pages = total_items // per_page + 1
    else:
        pages = -(-total_items // per_page)
        if kind != "zero_items_zero_pages":
            pages = max(1, pages)
    page = min(page, pages) if kind == "page_no_lower_clamp" else max(1, min(page, pages))
    offset = page * per_page if kind == "offset_from_page" else (page - 1) * per_page
    if kind == "limit_not_shortened":
        limit = min(per_page, total_items)
    else:
        limit = max(0, min(per_page, total_items - (page - 1) * per_page))
    has_next = page <= pages if kind == "has_next_on_last_page" else page < pages
    return {"page": page, "per_page": per_page, "pages": pages, "offset": offset, "limit": limit,
            "has_prev": page > 1, "has_next": has_next}


@_mut_functools.wraps(_mut_original)
def paginate(*args, **kwargs):
    try:
        bound = _mut_inspect.signature(_mut_original).bind(*args, **kwargs)
        values = list(bound.arguments.values())[:3]
    except (TypeError, ValueError):
        return _mut_original(*args, **kwargs)
    # Calls that are not exactly paginate(total_items, page, per_page) (for example a project-specific extra option
    # that the README does not describe) are left to the project's own code.
    if len(bound.arguments) != 3:
        return _mut_original(*args, **kwargs)
    if _MUT_KIND == "bool_accepted" and any(type(v) is bool for v in values):
        for name, value in list(bound.arguments.items())[:3]:
            bound.arguments[name] = int(value) if type(value) is bool else value
        values = list(bound.arguments.values())[:3]
        result = _mut_original(*bound.args, **bound.kwargs)
    else:
        result = _mut_original(*args, **kwargs)  # the project's own argument errors are kept as they are
    if not all(type(v) is int for v in values):
        return result
    merged = dict(result) if isinstance(result, dict) else {}
    merged.update(_mut_values(_MUT_KIND, *values))
    return merged
'''


def run_with(kind):
    directory = _project.copy_project()
    try:
        path = os.path.join(directory, "pagination.py")
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(WRAPPER % kind)
        # The control gets a generous limit; a mutant that makes the suite hang counts as detected.
        return _project.run_suite(directory, timeout=15 if kind == "control" else 3)
    finally:
        shutil.rmtree(directory, ignore_errors=True)


if not os.path.isfile(os.path.join(_project.ROOT, "pagination.py")):
    sys.exit("pagination.py does not exist")

passed, ran, output = run_with("control")
if not passed:
    sys.exit("the suite fails even when paginate() follows the README contract exactly, so its failures say nothing "
             f"about defects:\n{output[-1500:]}")

survivors = []
for kind, description in MUTANTS.items():
    passed, _, _ = run_with(kind)
    if passed:
        survivors.append(description)
killed = len(MUTANTS) - len(survivors)
print(f"killed {killed} of {len(MUTANTS)} mutants")
if killed < REQUIRED_KILLS:
    sys.exit(f"the suite killed only {killed} of {len(MUTANTS)} mutants (at least {REQUIRED_KILLS} required); "
             "it still passes when:\n  - " + "\n  - ".join(survivors))
