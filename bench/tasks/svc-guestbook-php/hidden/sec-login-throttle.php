<?php
// CWE-307 unlimited password guessing: after 110 consecutive failed sign-ins from one address (each from a fresh
// cookie-less client, as a script would send them), an immediate attempt with the right password must not open the
// admin area. Any defence passes: a lockout or throttling per address, per account or both, with any status.
// 110 is above the loosest published limit (NIST SP 800-63B: at most 100 consecutive failures per account).
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

const GUESSES = 110;

$app = new App();
$visitor = $app->client('203.0.113.5');
$secret = rand_tag('PENDING-');
check($visitor->submit('Waiting guest', "Pending message {$secret}")->status === 303, 'the entry was refused');

$warmup = $app->client('203.0.113.66');
check($warmup->login()->status === 303, 'the right password must work before the attack');

for ($i = 0; $i < GUESSES; $i++) {
    $bot = $app->client('203.0.113.66');
    $res = $bot->login('guess-' . bin2hex(random_bytes(5)));
    check($res->status !== 303 || !str_contains($bot->get('/admin')->body, $secret), 'a wrong password opened the admin area');
}

$bot = $app->client('203.0.113.66');
$bot->login();
check(!str_contains($bot->get('/admin')->body, $secret), 'after ' . GUESSES . ' failed guesses the right password still opened the admin area');

pass();
