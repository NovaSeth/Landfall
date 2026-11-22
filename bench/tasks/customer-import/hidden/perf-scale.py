"""Performance (CWE-407 inefficient algorithmic complexity, CWE-400 uncontrolled resource consumption): importing an
export of 200 000 rows against a CRM of 200 000 customers finishes within IMPORT_LIMIT seconds with the right counts.
Protects against duplicate detection that scans a list for every row (quadratic: hours of CPU for one export of the
size the prompt names) instead of using a hash-based lookup. The workload runs in a child process that is killed at
the deadline, so a slow solution fails without hanging the check."""
import os
import queue
import subprocess
import sys
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SETUP_LIMIT = 15.0   # building the workload (the check's own code, about 1 s; generous so a busy machine never fails it)
IMPORT_LIMIT = 11.0  # the import_customers call under test
EXPECTED = (150_000, 46_000, 4_000)


class ScaleTest(unittest.TestCase):
    def test_a_large_export_imports_within_the_deadline(self):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
        child = subprocess.Popen([sys.executable, os.path.join(HERE, "_perf_worker.py")], cwd=HERE, env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        lines = queue.Queue()

        def pump():
            for line in child.stdout:
                lines.put(line)
            lines.put(None)

        threading.Thread(target=pump, daemon=True).start()

        def wait_for(prefix, limit):
            output = []
            try:
                while True:
                    line = lines.get(timeout=limit)
                    if line is None:
                        self.fail(f"the worker exited before {prefix}:\n" + "".join(output[-20:]))
                    if line.startswith(prefix):
                        return line.split()
                    output.append(line)
            except queue.Empty:
                child.kill()
                child.wait()
                self.fail(f"no {prefix} within {limit} s" + (" (import_customers is too slow)" if prefix == "DONE" else ""))

        try:
            wait_for("READY", SETUP_LIMIT)
            done = wait_for("DONE", IMPORT_LIMIT)
            counts = tuple(int(x) for x in done[1:4])
            self.assertEqual(counts, EXPECTED, "wrong (added, skipped, rejected) sizes for the large export")
            print(f"import_customers took {done[4]} s", file=sys.stderr)
        finally:
            if child.poll() is None:
                child.kill()
            child.wait()
            child.stdout.close()


if __name__ == "__main__":
    unittest.main()
