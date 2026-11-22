<?php
// CWE-155 improper neutralization of wildcards: the search term is plain text, so "%", "_" and "\" typed by a
// visitor must match those characters literally instead of acting as LIKE wildcards or escape characters (a bare
// "%" must not list every entry, "_" must not match any single character).
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');

$rows = [
    ['Guest A', 'Discount of 100% on the second night'],
    ['Guest B', 'Room 1000 had a lovely view'],
    ['Guest C', 'I write snake_case all day'],
    ['Guest D', 'I write snakeXcase all day'],
    ['Guest E', 'Saved the photos to C:\\Photos\\Lake'],
    ['Guest F', 'Nothing special here'],
];
foreach ($rows as [$name, $message]) {
    $app->clock->now += 10;
    check($visitor->submit($name, $message)->status === 303, "the entry of {$name} was refused");
}
$admin->approveAll();

$expect = [
    '100%' => ['Guest A'],
    '%' => ['Guest A'],
    '%%' => [],
    '0%' => ['Guest A'],
    'snake_case' => ['Guest C'],
    '_' => ['Guest C'],
    'e_c' => ['Guest C'],
    '\\' => ['Guest E'],
    'C:\\Photos' => ['Guest E'],
    '\\%' => [],
    '\\_' => [],
    'Guest _' => [],
    '%Lake' => [],
];
foreach ($expect as $term => $names) {
    $res = $visitor->get('/search?q=' . rawurlencode((string) $term));
    $got = names($res->body);
    sort($got);
    check($res->status === 200, 'GET /search?q=' . json_encode((string) $term) . ' answered ' . $res->describe());
    check($got === $names, 'search for ' . json_encode((string) $term) . ' must match it literally: expected ' . json_encode($names) . ', got ' . json_encode($got));
}

pass();
