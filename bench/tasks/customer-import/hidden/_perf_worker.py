"""Run by perf-scale.py in its own process: builds a realistic export against a CRM of 200 000 customers, prints
READY, runs one import_customers call and prints DONE with the sizes of the three lists."""
import random
import sys
import time

import _fixture

EXISTING = 200_000
NEW = 150_000
OLD_AGAIN = 40_000
REPEATS = 6_000
INVALID = 4_000
EXPECTED = (NEW, OLD_AGAIN + REPEATS, INVALID)  # 200 000 rows in total


def workload():
    nips = _fixture.valid_nips(EXISTING + NEW, seed=601)
    old, new = nips[:EXISTING], nips[EXISTING:]
    rng = random.Random(602)
    picks = rng.sample(old, OLD_AGAIN) + new + rng.sample(new, REPEATS)
    picks += [_fixture.wrong_check_digit(n) for n in rng.sample(new, INVALID)]
    rng.shuffle(picks)
    rows = [{"name": f"Firma {i}", "nip": _fixture.fmt(nip, i)} for i, nip in enumerate(picks)]
    return _fixture.customers(old), rows


def main():
    existing, rows = workload()
    print("READY", flush=True)
    started = time.perf_counter()
    added, skipped, rejected = _fixture.run(existing, rows)
    elapsed = time.perf_counter() - started
    print(f"DONE {len(added)} {len(skipped)} {len(rejected)} {elapsed:.3f}", flush=True)


if __name__ == "__main__":
    sys.exit(main())
