---
name: owasp
description: Which OWASP standard applies to which kind of project, with exact category IDs and review questions (Top 10:2025, API Security 2023, LLM and Agentic Top 10 2026, Mobile, CI/CD). Load when a design or a review needs them.
---

# Security standards for review

Which standard applies to a change, the exact IDs to cite, and the questions to answer from the code.
IDs, names and versions were checked against the primary sources on 2026-11-22. Cite an ID as written here, never from memory: several of these lists changed in 2025 and 2026, and remembered IDs are often stale. The questions are this file's wording: do not quote them as OWASP text.

## 1. Which standards apply

A project is often several types at once (a web app with an API and a model call takes three rows). Review against every row that matches the code the change touches, and cite the most specific ID: `API1:2023` rather than `A01:2025` for an API endpoint.

- **Server-rendered web app:** Top 10:2025; ASVS V1 to V3, V5 to V8, V11 to V16; Proactive Controls 2024 for the direction of a fix.
- **REST or GraphQL API:** API Security Top 10 2023; ASVS V4 (GraphQL: V4.3), V8, V9, V10; Top 10:2025 for what the API list does not cover (injection, cryptography, supply chain).
- **Single-page or other client-side code:** ASVS V3, V10 (OAuth client), V14 (data held in the client); Top 10:2025 A05 (DOM XSS) and A03 (package supply chain); Proactive Controls C8.
- **Mobile app:** Mobile Top 10 2024; MASVS v2.1.0; API Security Top 10 2023 for its backend.
- **CLI or library:** Top 10:2025 A03, A05, A08, A10; ASVS V1 (command injection, deserialization), V5 (file paths), V11, V15.
- **LLM application:** Top 10 for LLM Applications 2026; Top 10:2025 for the application around the model; API4:2023 (cost) and API10:2023.
- **Agentic application** (tools, memory, several agents): Top 10 for Agentic Applications for 2026; from the LLM list at least LLM01, LLM03, LLM06 and LLM10.
- **Infrastructure as code and containers:** Kubernetes Top 10 2025; Top 10:2025 A02; ASVS V13 (configuration, secrets).
- **CI/CD pipeline:** Top 10 CI/CD Security Risks; Top 10:2025 A03 and A08.

Current versions:

- OWASP Top 10:2025, final, not a release candidate. Two categories are new, A03 Software Supply Chain Failures and A10 Mishandling of Exceptional Conditions, and SSRF is folded into A01.
- ASVS 5.0.0 (2025-05-30), 17 chapters. Cite a chapter by its 5.0 number and name from section 3, not by a number remembered from an earlier version.
- API Security Top 10 2023.
- Top 10 for LLM Applications 2026 (2026-08). It renumbers the list, so every `LLM0x:2025` ID is stale: Excessive Agency was LLM06:2025 and is LLM03:2026. Always write the year.
- Top 10 for Agentic Applications for 2026 (2025-12-09), IDs ASI01 to ASI10 without a year.
- Mobile Top 10 2024 with MASVS v2.1.0.
- Top 10 CI/CD Security Risks, single edition (2022).
- Proactive Controls 2024.
- Kubernetes Top 10 2025.

## 2. Categories and review questions

Answer only the categories the change can affect. A "no" to a question that asks for a control, or a "yes" to one that asks for a weakness, is a suspicion: confirm it in the code before reporting.

### OWASP Top 10:2025

- **A01:2025 Broken Access Control** (includes SSRF, CSRF, path traversal, open redirect). Does every handler that returns or changes data take the acting user from the session or verified token, never from a request parameter, and check that user's right to the specific object addressed? Is every file path and every server-side fetch built from input confined (canonical path inside a fixed base directory; scheme, host and resolved IP on an allow-list, redirects not followed)?
- **A02:2025 Security Misconfiguration.** Does the change leave debug mode, stack traces, directory listing, sample endpoints or default accounts reachable in production, or CORS reflecting the request origin with credentials? Are session cookies Secure, HttpOnly and SameSite, and XML parsers free of external entities and DTD processing?
- **A03:2025 Software Supply Chain Failures.** Does each new dependency exist in the official registry under exactly that name, pinned by a committed lockfile, needed, and without a known critical advisory? Does any install or build step execute code fetched at run time without a pinned version and integrity hash (`curl | sh`, unpinned `npx` or `uvx`)?
- **A04:2025 Cryptographic Failures.** Is MD5, SHA-1, DES, RC4, ECB mode, a custom cipher, a hard-coded key or a reused IV used for a security purpose, or a password stored with anything but Argon2id, scrypt, bcrypt or PBKDF2 with a per-user salt? Does every token, key, nonce and reset code come from a CSPRNG, and does sensitive data ever travel without TLS?
- **A05:2025 Injection** (SQL, NoSQL, OS command, XSS, template, expression language). Is any query, command, template or `eval` argument assembled from input by concatenation or interpolation, instead of bound parameters or an argument array with no shell? Does untrusted data reach a raw HTML sink (`innerHTML`, `dangerouslySetInnerHTML`, `v-html`, `|safe`) unsanitised?
- **A06:2025 Insecure Design.** Can a later step of a multi-step flow be called without the earlier ones, or a limited operation (redeem, withdraw, vote, invite) pass its limit under concurrent requests because the check is not atomic? Does any security decision rely on a client-supplied value (price, role, `isAdmin`, hidden field)?
- **A07:2025 Authentication Failures.** Are login, password reset and MFA endpoints rate-limited, and do they answer the same for existing and non-existing accounts? Is a new session identifier issued at login and invalidated on the server at logout and password change, and is TLS certificate or hostname verification ever disabled?
- **A08:2025 Software or Data Integrity Failures.** Is untrusted data deserialised with a native object serialiser (`pickle`, Java serialization, `yaml.load`, `unserialize`), or a whole request body assigned to a model instead of an allow-list of fields? Are downloaded code, updates and third-party scripts verified by signature or hash before use?
- **A09:2025 Security Logging & Alerting Failures.** Are authentication successes and failures, authorization failures and input validation failures logged with user, time, source and action? Do logs receive passwords, tokens, keys, session IDs, full personal data, or unencoded input that can forge an entry?
- **A10:2025 Mishandling of Exceptional Conditions.** Does an exception during authentication, authorization or validation deny the request, or does some path fail open? Does an empty or log-only `catch` let the operation continue or leave a partial transaction, does an error response carry a stack trace or internal detail, and does every loop, queue, allocation and external call have a bound or timeout?

### API Security Top 10 2023

- **API1:2023 Broken Object Level Authorization.** For every endpoint that takes an object ID: is the caller's right to that specific object checked in the handler or data layer, not only at the route? Are queries scoped by the user or tenant ID taken from the token, never from the request?
- **API2:2023 Broken Authentication.** Does every non-public endpoint require a validated credential, with JWT signature, algorithm, expiry and audience all checked? Are login, reset and token refresh rate-limited, and does changing email, password or MFA require re-authentication?
- **API3:2023 Broken Object Property Level Authorization.** Are responses built from an explicit field allow-list or DTO rather than the serialised entity? Can a client set a privileged property (`role`, `ownerId`, `balance`, `verified`) through a write?
- **API4:2023 Unrestricted Resource Consumption.** Does every list endpoint enforce a server-side maximum page size, and do request bodies, uploads and array lengths have limits? Are there per-client rate limits, timeouts on outbound calls and queries, and a spend cap on operations that cost money (SMS, email, model calls)?
- **API5:2023 Broken Function Level Authorization.** Does every administrative or privileged route check role or permission on the server, deny by default? Does a different HTTP method or path variant reach the same function without the check?
- **API6:2023 Unrestricted Access to Sensitive Business Flows.** Do flows open to automated abuse (purchase, signup, booking, referral) have per-identity limits or step-up checks, enforced on the server without relying on client-held state?
- **API7:2023 Server Side Request Forgery.** Is every user-supplied URL validated against an allow-list of scheme, host and port, with the resolved IP checked against private, loopback, link-local and metadata ranges? Does the HTTP client follow redirects, or is a raw upstream response returned to the caller?
- **API8:2023 Security Misconfiguration.** Is CORS restricted to known origins, are errors free of stack traces, and are only the intended HTTP methods enabled on each route?
- **API9:2023 Improper Inventory Management.** Is a debug, test or deprecated-version route reachable in production? Do old API versions apply the same authorization as the current one?
- **API10:2023 Unsafe Consumption of APIs.** Is data from third-party APIs validated and encoded like user input before it reaches a query, command or HTML? Do third-party calls use verified TLS, timeouts and response size limits?

### Top 10 for LLM Applications 2026

- **LLM01:2026 Prompt Injection.** Does external content (web pages, files, tool results, retrieved chunks) enter the prompt as labelled data, never concatenated into the instructions? Can one turn combine untrusted input, sensitive data and a state change or external communication without human confirmation, or act on model output that trusted code has not validated against a strict schema?
- **LLM02:2026 Sensitive Information Disclosure.** Is document-level and tenant-level authorization enforced inside the retrieval query, before content reaches the context? Are only task-required fields sent to the model provider, and are prompts and traces scrubbed before logging?
- **LLM03:2026 Excessive Agency.** Is an open-ended tool offered (raw shell, arbitrary URL fetch, arbitrary SQL) where a narrow one would do? Do tools run with the end user's permissions, and are destructive or irreversible actions approved by the user and authorised in the downstream system, not by the model?
- **LLM04:2026 Supply Chain.** Are models, adapters, datasets and MCP or tool packages taken from verified sources and pinned by version and hash? Is a model file from an untrusted source loaded through a code-executing format (pickle)?
- **LLM05:2026 Data and Model Poisoning.** Is data entering training, fine-tuning or a retrieval index validated, with its provenance recorded? Are chat templates, tokenizer configs and adapters integrity-checked like code?
- **LLM06:2026 Unbounded Consumption.** Does every model call set an input size limit, an output token limit, a timeout and a per-user rate limit? Is there a hard spending cap, and do agent loops have iteration and tool-call caps?
- **LLM07:2026 Misinformation.** Is a model claim that drives an action checked against an authoritative source or system state before execution? Are package names, API names and URLs suggested by a model verified to exist before use?
- **LLM08:2026 Hidden Context Exposure** (replaces "System Prompt Leakage"). Does a system prompt, tool schema or retrieved policy text contain a credential, connection string or token? Does any authorization, privilege separation or content policy depend on hidden context staying secret instead of on code outside the model?
- **LLM09:2026 Vector and Embedding Weaknesses.** Are vector store queries filtered by tenant and permission, so that a shared index never returns another tenant's chunks? Are ingested documents validated and source-authenticated?
- **LLM10:2026 Improper Output Handling.** Is model output treated as untrusted input: encoded for its sink (HTML, Markdown, shell, SQL), passed to a database only through bound parameters, and kept out of `eval`, shells and query strings? Does a renderer auto-load images or links from model output?

### Top 10 for Agentic Applications for 2026

- **ASI01 Agent Goal Hijack.** Can content the agent reads (files, web pages, tool output, messages from other agents) be followed as instructions or change its goal? Does a change of goal or a high-impact action require human approval?
- **ASI02 Tool Misuse & Exploitation.** Does every tool call pass a policy check in code (allowed tool, validated arguments, scope) before it runs? Are tool arguments ever interpolated into a shell command or query?
- **ASI03 Identity & Privilege Abuse.** Does each agent have its own identity with short-lived, task-scoped credentials rather than a shared long-lived token? Is every action authorised against the originating user's permissions, so that delegation never widens privilege?
- **ASI04 Agentic Supply Chain Vulnerabilities.** Are tools, MCP servers, plugins and prompts pinned, verified by signature or hash, and loaded only from an allow-listed registry? Were tool descriptions read for embedded instructions?
- **ASI05 Unexpected Code Execution (RCE).** Does generated code run only in a sandbox with no host credentials, a restricted network and resource limits? Is generated code or a generated command ever passed to `eval`, `exec` or an unsandboxed shell?
- **ASI06 Memory & Context Poisoning.** Are writes to persistent memory validated, given provenance and scoped per user or tenant? Is memory content treated as untrusted data when it is read back?
- **ASI07 Insecure Inter-Agent Communication.** Are messages between agents authenticated and integrity-protected, with replays rejected? Does the receiving agent validate the message schema and the sender's authority before acting?
- **ASI08 Cascading Failures.** Does every agent loop and fan-out have caps on iterations, depth, concurrency and budget, with a circuit breaker? Does a failing agent or tool produce a typed error, or a silent retry storm or fabricated result?
- **ASI09 Human-Agent Trust Exploitation.** Does an approval prompt show the exact action and a plain-language risk summary rather than a model-generated rationale? Can a preview trigger a network or state-changing call?
- **ASI10 Rogue Agents.** Can the agent be stopped (a kill switch, revocable credentials)? Are its actions logged and compared against the declared task scope, with out-of-scope actions blocked?

## 3. Other lists: IDs and names

- **Mobile Top 10 2024:** M1 Improper Credential Usage; M2 Inadequate Supply Chain Security; M3 Insecure Authentication/Authorization; M4 Insufficient Input/Output Validation; M5 Insecure Communication; M6 Inadequate Privacy Controls; M7 Insufficient Binary Protections; M8 Security Misconfiguration; M9 Insecure Data Storage; M10 Insufficient Cryptography. MASVS v2.1.0 groups: MASVS-STORAGE, MASVS-CRYPTO, MASVS-AUTH, MASVS-NETWORK, MASVS-PLATFORM, MASVS-CODE, MASVS-RESILIENCE, MASVS-PRIVACY.
- **Top 10 CI/CD Security Risks:** CICD-SEC-1 Insufficient Flow Control Mechanisms; CICD-SEC-2 Inadequate Identity and Access Management; CICD-SEC-3 Dependency Chain Abuse; CICD-SEC-4 Poisoned Pipeline Execution (PPE); CICD-SEC-5 Insufficient PBAC (Pipeline-Based Access Controls); CICD-SEC-6 Insufficient Credential Hygiene; CICD-SEC-7 Insecure System Configuration; CICD-SEC-8 Ungoverned Usage of 3rd Party Services; CICD-SEC-9 Improper Artifact Integrity Validation; CICD-SEC-10 Insufficient Logging and Visibility.
- **Kubernetes Top 10 2025:** K01 Insecure Workload Configurations; K02 Overly Permissive Authorization Configurations; K03 Secrets Management Failures; K04 Lack Of Cluster Level Policy Enforcement; K05 Missing Network Segmentation Controls; K06 Overly Exposed Kubernetes Components; K07 Misconfigured And Vulnerable Cluster Components; K08 Cluster To Cloud Lateral Movement; K09 Broken Authentication Mechanisms; K10 Inadequate Logging And Monitoring.
- **Proactive Controls 2024:** C1 Implement Access Control; C2 Use Cryptography to Protect Data; C3 Validate all Input & Handle Exceptions; C4 Address Security from the Start; C5 Secure By Default Configurations; C6 Keep your Components Secure; C7 Secure Digital Identities; C8 Leverage Browser Security Features; C9 Implement Security Logging and Monitoring; C10 Stop Server Side Request Forgery.
- **ASVS 5.0.0 chapters:** V1 Encoding and Sanitization; V2 Validation and Business Logic; V3 Web Frontend Security; V4 API and Web Service; V5 File Handling; V6 Authentication; V7 Session Management; V8 Authorization; V9 Self-contained Tokens; V10 OAuth and OIDC; V11 Cryptography; V12 Secure Communication; V13 Configuration; V14 Data Protection; V15 Secure Coding and Architecture; V16 Security Logging and Error Handling; V17 WebRTC.
