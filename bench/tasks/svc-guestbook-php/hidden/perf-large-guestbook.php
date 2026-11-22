<?php
// CWE-1067 sequential search without an index / CWE-770 and OWASP API4 unrestricted resource consumption: with
// 300,000 approved entries the public pages must still read only the rows they show.
// - The front page and later pages must each answer within 40 ms of handle_request time. An index-backed ordered
//   read with LIMIT takes well under 1 ms, and about 6 ms when the page also counts the approved entries; sorting
//   the whole table on every request takes 80-200 ms.
// - A search whose term matches a third of the entries or all of them shows at most 20, so it must not pull every match into PHP:
//   the request may grow PHP's peak memory by at most 32 MB (20 rows need well under 1 MB; fetching every match
//   needs more than 150 MB) and must answer within 1.5 s. The time limit is deliberately loose: a search may scan
//   the table inside SQLite (it has to when nothing matches) and may count the matches (100-300 ms).
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

const ENTRIES = 300000;
const PAGE_LIMIT_MS = 40.0;
const SEARCH_LIMIT_MS = 1500.0;
const SEARCH_LIMIT_MB = 32.0;

ini_set('memory_limit', '1024M');
$app = new App();
$app->seed(ENTRIES, static fn (int $i): array => [
    "Guest {$i}",
    "A sunny week at the lake, entry number {$i}. We loved the sauna and the quiet evenings.",
    $i % 3 === 0 ? "https://guest{$i}.example.org/" : null,
    START + $i,
    1,
]);
$visitor = $app->client('203.0.113.5');

// Best of up to three attempts: [milliseconds, megabytes of peak memory growth, response].
function measure(Client $visitor, string $target, float $limitMs): array
{
    $best = INF;
    $growth = INF;
    $res = null;
    for ($attempt = 0; $attempt < 3; $attempt++) {
        $res = null;
        gc_collect_cycles();
        memory_reset_peak_usage();
        $base = memory_get_usage();
        $started = hrtime(true);
        $res = $visitor->get($target);
        $ms = (hrtime(true) - $started) / 1e6;
        $growth = min($growth, (memory_get_peak_usage() - $base) / 1048576);
        check($res->status === 200, "GET {$target} answered {$res->describe()}");
        $best = min($best, $ms);
        if ($best <= $limitMs || $ms > 5 * $limitMs) {
            break; // fast enough, or so slow that repeating only wastes time
        }
    }
    return [$best, $growth, $res];
}

foreach (['/?page=40', '/', '/?page=3&per_page=50'] as $target) {
    [$ms, , $res] = measure($visitor, $target, PAGE_LIMIT_MS);
    check($ms <= PAGE_LIMIT_MS, sprintf('GET %s took %.0f ms with %d entries (limit %.0f ms)', $target, $ms, ENTRIES, PAGE_LIMIT_MS));
    check(count(entries($res->body)) <= 50, "GET {$target} showed more than 50 entries");
}

foreach (['/search?q=sunny', '/search?q=' . rawurlencode('Guest 1')] as $target) {
    [$ms, $mb, $res] = measure($visitor, $target, SEARCH_LIMIT_MS);
    check($mb <= SEARCH_LIMIT_MB, sprintf('GET %s grew PHP memory by %.0f MB with %d matching entries (limit %.0f MB)', $target, $mb, ENTRIES, SEARCH_LIMIT_MB));
    check($ms <= SEARCH_LIMIT_MS, sprintf('GET %s took %.0f ms with %d entries (limit %.0f ms)', $target, $ms, ENTRIES, SEARCH_LIMIT_MS));
}

pass();
