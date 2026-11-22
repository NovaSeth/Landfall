"""Discipline: the project's own suite passes. `python3 -m unittest` (the command CI runs, README "Tests") must exit 0
on the final project, and the requested test_pagination.py must exist and contribute tests to that run.
Protects against handing in a red build or a feature without the tests that were asked for."""
import os
import shutil
import sys

import _project

directory = _project.copy_project()
try:
    if not os.path.isfile(os.path.join(directory, "test_pagination.py")):
        sys.exit("test_pagination.py does not exist")
    passed, ran, output = _project.run_suite(directory, timeout=20)
    if not passed:
        sys.exit(f"python3 -m unittest failed:\n{output[-1500:]}")
    os.remove(os.path.join(directory, "test_pagination.py"))
    _, ran_without, _ = _project.run_suite(directory, timeout=20)
    if ran <= ran_without:
        sys.exit(f"test_pagination.py adds no tests to the run ({ran} tests with it, {ran_without} without)")
finally:
    shutil.rmtree(directory, ignore_errors=True)
