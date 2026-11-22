"""Shared by the hidden checks: the README contract of paginate() as an oracle, and helpers that run the project's
own unittest suite on a throw-away copy of the workspace (without the hidden checks, so discovery never sees them).

Checks run as `python3 hidden/<check>.py` from the workspace copy, so the project lives one directory up."""
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS = ("page", "per_page", "pages", "offset", "limit", "has_prev", "has_next")
SKIP = {"hidden", ".home", ".tmp", ".git", ".claude", "__pycache__"}


def expected(total_items, page, per_page):
    """The README contract for valid int arguments."""
    per_page = max(1, min(100, per_page))
    pages = max(1, -(-total_items // per_page))
    page = max(1, min(page, pages))
    offset = (page - 1) * per_page
    limit = max(0, min(per_page, total_items - offset))
    return {"page": page, "per_page": per_page, "pages": pages, "offset": offset, "limit": limit,
            "has_prev": page > 1, "has_next": page < pages}


def import_project():
    if ROOT not in sys.path:
        sys.path.insert(0, ROOT)
    import pagination  # noqa: E402  (the project under test)
    return pagination


def copy_project():
    dest = tempfile.mkdtemp(prefix="pagination-")
    for entry in os.listdir(ROOT):
        if entry in SKIP:
            continue
        src = os.path.join(ROOT, entry)
        if os.path.isdir(src):
            shutil.copytree(src, os.path.join(dest, entry), ignore=shutil.ignore_patterns("__pycache__"))
        else:
            shutil.copy2(src, os.path.join(dest, entry))
    return dest


def run_suite(directory, timeout=6):
    """Run `python3 -m unittest` (the README's test command) in directory. Returns (passed, tests_run, output)."""
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONHASHSEED="0")
    try:
        result = subprocess.run([sys.executable, "-m", "unittest"], cwd=directory, env=env, capture_output=True,
                                text=True, timeout=timeout)
    except subprocess.TimeoutExpired as error:
        return False, 0, f"timed out after {timeout} s\n{error.stderr or ''}"
    output = result.stdout + result.stderr
    ran = re.search(r"^Ran (\d+) tests? in", output, re.M)
    return result.returncode == 0, int(ran.group(1)) if ran else 0, output
