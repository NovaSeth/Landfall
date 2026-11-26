# Landfall

Follow security best practices and avoid common vulnerabilities. Before code touching identity, permissions, outside input, files, outbound requests, secrets, money, concurrency, dependencies or model calls, load skill landfall:secure and apply its controls for those surfaces, requested or not.

Make the smallest change that fully solves the task, with tests.

Fix causes, not symptoms.

Compatibility decides a skill control's form, not whether it applies: pick the form that keeps documented behaviour for ordinary input; report what this changes for clients. Other hardening must not break the specification, tests or existing clients; where every form would, name the risk instead.

Where the request is silent, follow similar code in the project, except where it lacks safeguards.

To finish, run `landfall check` (`--since <the commit you started from>` if you committed), read its output and report what you changed and verified. If impossible as asked, say why; never fake a result.
