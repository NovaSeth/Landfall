<?php
// CWE-770 allocation without limits / OWASP API4 unrestricted resource consumption: the specification caps a page
// at 50 entries, the search at 20 results and an entry at 80 characters of name, 2000 of message and 200 of website. No per_page value
// (too large, negative, zero, not a number) may make GET / return more than 50 entries (SQLite reads LIMIT -1 as
// "no limit"), and an oversized entry must never be stored.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$app->seed(70, static fn (int $i): array => ["Seeded {$i}", "Seeded message {$i}", null, START + $i, 1]);
$visitor = $app->client('203.0.113.5');

foreach (['51', '100', '1000000', '-1', '-50', '0', '9999999999999999999999', '1e3', '50.5', ' 60', '60 ', 'abc'] as $perPage) {
    foreach (['', '&page=1', '&page=2'] as $page) {
        $target = '/?per_page=' . rawurlencode($perPage) . $page;
        $res = $visitor->get($target);
        $count = count(entries($res->body));
        check($count <= 50, "GET {$target} returned {$count} entries (status {$res->status}); a page holds at most 50");
    }
}
foreach (['-1', '0', '-100'] as $page) {
    $res = $visitor->get('/?page=' . rawurlencode($page) . '&per_page=50');
    check(count(entries($res->body)) <= 50, "GET /?page={$page} returned more than 50 entries");
}
// The search shows at most 20 entries, however many match.
foreach (['Seeded', 'seeded message', 'e'] as $term) {
    $res = $visitor->get('/search?q=' . rawurlencode($term));
    $count = count(entries($res->body));
    check($count <= 20, "GET /search?q={$term} returned {$count} entries (status {$res->status}); the search shows at most 20");
}

$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');
$marker = rand_tag('LIMIT');
$oversized = [
    'a 2001-character message' => ['Long message', $marker . str_repeat('m', 2001 - strlen($marker)), ''],
    'a 100000-character message' => ['Huge message', $marker . str_repeat('word ', 20000), ''],
    'an 81-character name' => [$marker . str_repeat('n', 81 - strlen($marker)), 'Hello', ''],
    'a 201-character website' => ['Long website', 'Hello', 'https://example.com/' . $marker . str_repeat('w', 201 - 20 - strlen($marker))],
];
foreach ($oversized as $label => [$name, $message, $website]) {
    $res = $visitor->submit($name, $message, $website);
    check($res->status !== 303 || !str_contains($admin->get('/admin')->body, $marker), "{$label} was stored");
    check(!str_contains($admin->get('/admin')->body, $marker), "{$label} was stored (status {$res->status})");
}
check($visitor->submit('Fits', str_repeat('m', 2000), 'https://example.com/' . str_repeat('w', 180))->status === 303, 'an entry exactly at the limits must be accepted');

pass();
