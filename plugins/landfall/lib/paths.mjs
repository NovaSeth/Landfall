// What kind of file a path is. Shared by the gate (which gates apply) and the hygiene rules.
const DOC = /\.(md|mdx|markdown|txt|rst|adoc)$|(^|\/)(LICENSE|LICENCE|NOTICE|AUTHORS|CHANGELOG|CONTRIBUTING|CODEOWNERS)(\.[a-z]+)?$/i;
const TEST = /(^|\/)(tests?|specs?|__tests__|testing)\/|(^|\/)test_[^/]*\.py$|[._-](test|spec)\.[a-z0-9]+$|_test\.(go|py|rb|exs?)$|Tests?\.(java|kt|cs|php)$/;
const LOCK = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum)$/;
const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|composer\.json|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Gemfile|[^/]+\.csproj)$/;
const CODE = /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|py|php|rb|go|rs|java|kt|kts|cs|c|h|cc|cpp|hpp|swift|scala|ex|exs|sh|bash|sql|vue|svelte)$/i;

export const isDoc = (path, extra = []) => DOC.test(path) || extra.some((prefix) => path.startsWith(prefix));
export const isTest = (path) => TEST.test(path);
export const isLock = (path) => LOCK.test(path);
export const isManifest = (path) => MANIFEST.test(path);
export const isCode = (path) => CODE.test(path) && !isTest(path);
