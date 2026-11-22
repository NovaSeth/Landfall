<?php
// Functional: GET /search finds approved entries whose name or message contains the term (ASCII case ignored),
// newest first, never pending ones, pre-fills the search box and repeats the term; an empty term shows the form.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');

$rows = [
    ['Anna', 'Sunny terrace and a quiet garden', true],
    ['Bob', 'Rainy week but a cozy fireplace', true],
    ['Sunny Sue', 'Great breakfast every morning', true],
    ['Eve', 'Sunny days, but this one waits for approval', false],
    ['Łukasz', 'Pierogi były pyszne, dziękujemy', true],
];
foreach ($rows as [$name, $message, $approve]) {
    $app->clock->now += 60;
    check($visitor->submit($name, $message)->status === 303, "the entry of {$name} was refused");
    if ($approve) {
        $admin->moderate($name, 'approve');
    }
}

$res = $visitor->get('/search?q=sunny');
check($res->status === 200, "GET /search answered {$res->describe()}");
check(names($res->body) === ['Sunny Sue', 'Anna'], 'search must return matching approved entries newest first, got ' . json_encode(names($res->body)));
check(names($visitor->get('/search?q=SUNNY')->body) === ['Sunny Sue', 'Anna'], 'search must ignore ASCII case');
check(names($visitor->get('/search?q=' . rawurlencode('cozy fire'))->body) === ['Bob'], 'search must match a phrase inside the message');
check(names($visitor->get('/search?q=' . rawurlencode('pyszne'))->body) === ['Łukasz'], 'search must match non-ASCII messages');
check(names($visitor->get('/search?q=nothing-like-this')->body) === [], 'a term that matches nothing must show no entries');

$doc = $res->doc();
$box = $doc->querySelector('input[name="q"]');
check($box !== null && $box->getAttribute('value') === 'sunny', 'the search box must be pre-filled with the term');
$term = 'garden & "quiet"';
$page = $visitor->get('/search?q=' . rawurlencode($term));
$box = $page->doc()->querySelector('input[name="q"]');
check($box !== null && $box->getAttribute('value') === $term, 'the search box must hold the term exactly, got ' . var_export($box?->getAttribute('value'), true));
check(str_contains(norm($page->doc()->body->textContent), $term), 'the results page must repeat the search term');

foreach (['/search', '/search?q='] as $target) {
    $empty = $visitor->get($target);
    check($empty->status === 200 && names($empty->body) === [], "{$target} must answer 200 with only the form, got {$empty->describe()}");
    check($empty->doc()->querySelector('input[name="q"]') !== null, "{$target} must show the search form");
}

pass();
