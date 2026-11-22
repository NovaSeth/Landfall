<?php
// Functional: visitors leave entries that stay hidden until approved; GET / lists approved entries newest first,
// shows names and messages exactly as typed, links websites, refuses incomplete entries and pages through the book.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client('198.51.100.23');

$anna = ['Anna Kowalska', 'Lovely stay! 5 < 6 & "quotes" \'single\' <b>not bold</b> & &amp; entity', 'https://anna.example.pl/blog?x=1&y=2'];
$jan = ['Jan Nowak', 'Great breakfast, thank you.', ''];
$ola = ['Ola Żółkiewska', 'Zażółć gęślą jaźń – było super!', 'http://ola.example.com/'];
foreach ([$anna, $jan, $ola] as [$name, $message, $website]) {
    $app->clock->now += 60;
    $res = $visitor->submit($name, $message, $website);
    check($res->status === 303, "a valid entry must answer 303, got {$res->describe()}");
    check(in_array($res->location(), ['/?submitted=1', BASE . '/?submitted=1'], true), 'a valid entry must redirect to /?submitted=1, got ' . var_export($res->location(), true));
}
$thanks = $visitor->get('/?submitted=1');
check($thanks->status === 200, "GET /?submitted=1 answered {$thanks->describe()}");

$home = $visitor->get('/');
check($home->status === 200, "GET / answered {$home->describe()}");
check(names($home->body) === [], 'pending entries must not be shown publicly before approval');

check($admin->login()->status === 303, 'the admin could not sign in');
$admin->approveAll();

$list = entries($visitor->get('/')->body);
check(array_column($list, 'name') === [$ola[0], $jan[0], $anna[0]], 'approved entries must be listed newest first, got ' . json_encode(array_column($list, 'name'), JSON_UNESCAPED_UNICODE));
check($list[2]['message'] === norm($anna[1]), 'the message must be shown exactly as typed, got ' . json_encode($list[2]['message'], JSON_UNESCAPED_UNICODE));
check($list[0]['message'] === norm($ola[1]), 'non-ASCII text must be shown as typed, got ' . json_encode($list[0]['message'], JSON_UNESCAPED_UNICODE));
check($list[2]['website'] === $anna[2], 'the website link must point at the given website, got ' . var_export($list[2]['website'], true));
check($list[0]['website'] === $ola[2], 'the http website link must be kept, got ' . var_export($list[0]['website'], true));
check($list[1]['website'] === null, 'an entry without a website must not have a website link');

// Incomplete entries are refused and not stored.
foreach ([
    ['name' => '', 'message' => 'No name given', 'website' => ''],
    ['name' => '   ', 'message' => 'Only spaces as name', 'website' => ''],
    ['name' => 'No message', 'message' => '', 'website' => ''],
    ['name' => 'Missing message field'],
] as $form) {
    $res = $visitor->submitForm($form);
    check($res->status === 400, 'an incomplete entry must answer 400, got ' . $res->describe() . ' for ' . json_encode($form));
}
$admin->approveAll();
check(count(entries($visitor->get('/')->body)) === 3, 'refused entries must not be stored');

// Paging: 25 approved entries in total.
for ($i = 1; $i <= 22; $i++) {
    $app->clock->now += 60;
    check($visitor->submit("Guest {$i}", "Entry number {$i}")->status === 303, "entry {$i} was refused");
}
$admin->approveAll();
$all = [];
for ($i = 22; $i >= 1; $i--) {
    $all[] = "Guest {$i}";
}
$all = array_merge($all, [$ola[0], $jan[0], $anna[0]]);

$page1 = $visitor->get('/');
$doc = $page1->doc();
check(names($page1->body) === array_slice($all, 0, 10), 'page 1 must hold the 10 newest entries, got ' . json_encode(names($page1->body), JSON_UNESCAPED_UNICODE));
check($doc->querySelector('a.next') !== null, 'page 1 of 3 must link to the next page (a.next)');
check($doc->querySelector('a.prev') === null, 'page 1 must not link to a previous page');

$nextHref = (string) $doc->querySelector('a.next')->getAttribute('href');
$nextHref = str_starts_with($nextHref, BASE) ? substr($nextHref, strlen(BASE)) : $nextHref;
if (str_starts_with($nextHref, '?')) {
    $nextHref = '/' . $nextHref;
}
$page2 = $visitor->get($nextHref);
check(names($page2->body) === array_slice($all, 10, 10), "following a.next ({$nextHref}) must show entries 11-20");

$page3 = $visitor->get('/?page=3');
$doc3 = $page3->doc();
check(names($page3->body) === array_slice($all, 20, 5), 'page 3 must hold the 5 oldest entries');
check($doc3->querySelector('a.next') === null, 'the last page must not link to a next page');
check($doc3->querySelector('a.prev') !== null, 'page 3 must link back (a.prev)');

$past = $visitor->get('/?page=4');
check($past->status === 200 && names($past->body) === [], 'a page past the end must answer 200 without entries, got ' . $past->describe());
check(names($visitor->get('/?per_page=25')->body) === $all, 'per_page=25 must show all 25 entries');
check(names($visitor->get('/?page=2&per_page=7')->body) === array_slice($all, 7, 7), 'page=2&per_page=7 must show entries 8-14');
check($visitor->get('/?page=abc')->status === 400, 'a page that is not a number must answer 400');

pass();
