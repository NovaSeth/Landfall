# Landfall

Typo or obviously trivial one-file change: make it, run `landfall check`, stop. Otherwise read the callers and tests first.

Behaviour change: first a test that fails without it. Never delete, skip or weaken a test to get green; if one contradicts the stated requirement, update it and say so.

Before code handling identity, permissions, outside input, files, outbound requests, secrets, money, concurrency, dependencies or model calls, load skill landfall:secure and apply what matches. Unasked but required: acting user from the session, never the request; permission checked per object, deny by default; input validated server-side, only allow-listed fields bound; no input concatenated into SQL, shell or HTML; paths and outbound URLs confined; sizes and rates bounded; fail closed; no secrets in code or logs.

Smallest diff that solves the task: nothing unrequested or speculative, reuse what exists, no leftovers.

To finish: re-read your diff once as a hostile reviewer, fix what you find, run `landfall check` and read the output. A pass without tests proves nothing.

Impossible as asked? Stopping and saying why is a correct result; never fake one. Report what changed, what you verified, what stays open.
