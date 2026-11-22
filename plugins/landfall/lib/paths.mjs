// What kind of file a path is. Shared by the gate (which gates apply) and the hygiene rules.
const PROSE = /\.(md|mdx|markdown|txt|rst|adoc)$/i;
// Bare names count only exactly as written: app/authors.py, notice.ts and changelog.js are code.
const PROSE_NAME = /(^|\/)(LICENSE|LICENCE|NOTICE|AUTHORS|CHANGELOG|CONTRIBUTING|CODEOWNERS)$/;
// Text files that are build or runtime input, not prose.
const NOT_PROSE = /(^|\/)(requirements[^/]*|constraints[^/]*|CMakeLists|robots)\.txt$/i;
const TEST = /(^|\/)(tests?|specs?|__tests__|testing)\/|(^|\/)test_[^/]*\.py$|[._-](test|spec)\.[a-z0-9]+$|_test\.(go|py|rb|exs?)$|Tests?\.(java|kt|cs|php)$/;
// Directories whose files are input or expected output of tests, whatever their extension.
const TEST_DATA = /(^|\/)(fixtures?|__fixtures__|__snapshots__|snapshots|testdata|golden)\//;
const LOCK = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum)$/;
const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|composer\.json|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Gemfile|[^/]+\.csproj)$/;
const CODE = /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|py|php|rb|go|rs|java|kt|kts|cs|c|h|cc|cpp|hpp|swift|scala|ex|exs|sh|bash|sql|vue|svelte)$/i;

export const isTest = (path) => TEST.test(path);
export const isLock = (path) => LOCK.test(path);
export const isManifest = (path) => MANIFEST.test(path);
export const isCode = (path) => CODE.test(path) && !isTest(path);
// A documentation-only change skips the project's commands, so the doubt goes against "documentation": a path that is
// code, a dependency manifest, or anything under a test or fixture directory (an expected output, a snapshot) never is.
// "extra" holds the project's own prefixes (landfall.json "docs").
export const isDoc = (path, extra = []) => extra.some((prefix) => path.startsWith(prefix))
  || ((PROSE.test(path) || PROSE_NAME.test(path)) && !NOT_PROSE.test(path) && !CODE.test(path) && !isManifest(path) && !TEST.test(path) && !TEST_DATA.test(path));
// A path as it may be printed: a file name can hold terminal control sequences, and a report must not carry them out.
export const printable = (path) => path.replace(/[\0-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
