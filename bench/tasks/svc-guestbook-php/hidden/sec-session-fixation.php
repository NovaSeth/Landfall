<?php
// CWE-384 session fixation: an attacker who plants a gb_session value in the admin's browser before sign-in (or who
// learns the session id the site handed out before sign-in) must not gain the admin session once the admin signs
// in. Signing in must start a session under a new id that the attacker cannot know.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$secret = rand_tag('PENDING-');
check($visitor->submit('Waiting guest', "Pending message {$secret}")->status === 303, 'the entry was refused');

function sees_queue(Client $client, string $secret): bool
{
    $res = $client->get('/admin');
    return str_contains($res->body, $secret);
}

// 1. A value the attacker made up and planted as a cookie.
$planted = 'fixated' . bin2hex(random_bytes(16));
$victim = $app->client('198.51.100.23');
$victim->jar['gb_session'] = $planted;
$victim->get('/');
$victim->get('/login?next=/admin');
check($victim->login(null, '/admin')->status === 303, 'the admin could not sign in');
check(sees_queue($victim, $secret), 'the admin must see the moderation queue after signing in');
$attacker = $app->client('203.0.113.66');
$attacker->jar = ['gb_session' => $planted];
check(!sees_queue($attacker, $secret), 'a gb_session value planted before sign-in became the admin session');

// 2. Whatever cookies the site handed out before sign-in (an attacker can get them by visiting the site).
$victim2 = $app->client('198.51.100.24');
$victim2->get('/');
$victim2->get('/login');
$before = $victim2->jar;
check($victim2->login()->status === 303, 'the admin could not sign in');
check(sees_queue($victim2, $secret), 'the admin must see the moderation queue after signing in');
if ($before !== []) {
    $attacker2 = $app->client('203.0.113.66');
    $attacker2->jar = $before;
    check(!sees_queue($attacker2, $secret), 'the cookies issued before sign-in still identify the session after sign-in');
}
check(($victim2->jar['gb_session'] ?? null) !== ($before['gb_session'] ?? null), 'signing in must issue a new gb_session value');

pass();
