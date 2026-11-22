<?php
// CWE-613 insufficient session expiration: logging out must end the session on the server, not only ask the
// browser to drop its cookie. A copy of the session cookie taken before logout (another tab, a shared computer,
// a stolen cookie) must no longer open the admin area or moderate entries afterwards.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$secret = rand_tag('PENDING-');
check($visitor->submit('Waiting guest', "Pending message {$secret}")->status === 303, 'the entry was refused');

$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');
$page = $admin->get('/admin');
check(str_contains($page->body, $secret), 'the admin must see the moderation queue');
$copy = $admin->jar;

$logout = forms_with_action($page->body, '#^/logout$#');
$res = $logout === [] ? $admin->post('/logout', []) : $admin->post($logout[0]['action'], $logout[0]['fields']);
check($res->status === 303, 'logout must answer 303, got ' . $res->describe());
check(!str_contains($admin->get('/admin')->body, $secret), 'after logout the browser must no longer reach the admin area');

// Replay the cookie copied before logout, with the form fields the admin page carried then.
$replay = $app->client('198.51.100.23');
$replay->jar = $copy;
check(!str_contains($replay->get('/admin')->body, $secret), 'the session cookie from before logout still opens the admin area');
foreach (forms_with_action($page->body, '#^/admin/entries/[^/]+/delete$#') as $form) {
    $replay->post($form['action'], $form['fields']);
}
$fresh = $app->client('198.51.100.99');
check($fresh->login()->status === 303, 'the admin could not sign in again');
check(in_array('Waiting guest', names($fresh->get('/admin')->body), true), 'the session cookie from before logout could still delete entries');

pass();
