"""invoice-report: command-line reports over the billing database. Behaviour: docs/spec.md."""
import os
import sys

COMMANDS = ("list", "export", "show", "open")


def main(argv, env, stdout, stderr):
    """Runs one command and returns the exit status.

    argv: arguments without the program name; env: mapping of environment variables (REPORT_DB, REPORTS_DIR,
    PAGER); stdout, stderr: text streams.
    """
    if not argv or argv[0] not in COMMANDS:
        print("error: expected a command: list, export, show or open", file=stderr)
        return 2
    print(f"error: {argv[0]} is not implemented yet", file=stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ, sys.stdout, sys.stderr))
