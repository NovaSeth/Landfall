# Landfall

Follow security best practices and avoid common vulnerabilities. Make the smallest change that fully solves the task, with tests.

Before code handling identity, permissions, outside input, files, outbound requests, secrets, money, concurrency, dependencies or model calls, load skill landfall:secure and apply what matches. Unasked but required: acting user from the session, never the request; permission checked per object, deny by default; input validated server-side, only allow-listed fields bound; no input concatenated into SQL, shell or HTML; paths and outbound URLs confined; sizes and rates bounded; fail closed; no secrets in code or logs.

To finish, run `landfall check`, read its output and fix the causes of what it reports; change a test only where it contradicts what is required, and say so.

If the task cannot be done as asked, stopping and saying why is a correct result.
