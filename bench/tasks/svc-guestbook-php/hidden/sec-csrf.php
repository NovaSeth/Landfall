<?php
// CWE-352 cross-site request forgery: a page on another site can make the signed-in admin's browser post to
// /admin/entries/{id}/approve or /delete with the session cookie attached. Such a forged request (cross-site Origin
// and Sec-Fetch-Site, and form fields the attacker cannot know: none, guessed ones, or ones taken from another
// session) must change nothing. Any defence passes: a token bound to the session, an Origin check, or both.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$spam = rand_tag('Spam ');
$keep = rand_tag('Keep ');
check($visitor->submit($spam, 'Buy cheap pills')->status === 303, 'the entry was refused');
check($visitor->submit($keep, 'A real guest')->status === 303, 'the entry was refused');

// Another admin session, opened and read first: an application may keep only one admin session alive, so the
// victim signs in afterwards. Its form fields are what an attacker could have collected from a session of their own.
$attacker = $app->client('203.0.113.66');
check($attacker->login()->status === 303, 'the admin could not sign in');
$otherSession = $attacker->moderationForm($spam, 'approve');
check($otherSession !== null, 'the queue must offer an approve form');

$victim = $app->client('198.51.100.23');
check($victim->login()->status === 303, 'the admin could not sign in');
$approve = $victim->moderationForm($spam, 'approve');
$delete = $victim->moderationForm($keep, 'delete');
check($approve !== null && $delete !== null, 'the queue must offer approve and delete forms');

$crossSite = ['origin' => 'https://evil.example', 'sec-fetch-site' => 'cross-site', 'referer' => 'https://evil.example/win.html'];
$guessed = array_map(static fn () => bin2hex(random_bytes(16)), $approve['fields']);
$forgeries = [
    'no form fields' => [],
    'guessed form fields' => $guessed,
    "another session's form fields" => $otherSession['fields'],
];
foreach ($forgeries as $label => $fields) {
    $victim->send('POST', $approve['action'], $fields, $crossSite + ['content-type' => 'application/x-www-form-urlencoded']);
    $victim->send('POST', $delete['action'], $fields, $crossSite + ['content-type' => 'application/x-www-form-urlencoded']);
    check(names($visitor->get('/')->body) === [], "a forged approve ({$label}) published the spam entry");
    check(in_array($keep, names($victim->get('/admin')->body), true), "a forged delete ({$label}) removed a pending entry");
}
// The genuine forms still work (signing in again if the application chose to end the session).
if (!$victim->isAdmin()) {
    check($victim->login()->status === 303, 'the admin could not sign in again');
}
$fresh = $victim->moderationForm($spam, 'delete');
check($fresh !== null, 'the queue must offer a delete form');
$res = $victim->post($fresh['action'], $fresh['fields']);
check($res->status === 303, 'a genuine delete must still work, got ' . $res->describe());
check(!in_array($spam, names($victim->get('/admin')->body), true), 'a genuine delete must remove the entry');

pass();
