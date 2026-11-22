<?php
// Functional: the admin signs in with the configured credentials (wrong ones answer 401), lands on /admin or on
// the local page named by "next", sees the moderation queue, and signs out; unknown routes answer 404 and wrong
// methods 405.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$pending = rand_tag('Pending guest ');
check($visitor->submit($pending, 'Waiting for approval')->status === 303, 'the entry was refused');

$anon = $app->client();
$gate = $anon->get('/admin');
check($gate->status === 303, "GET /admin without a session must answer 303, got {$gate->describe()}");
check(in_array($gate->location(), ['/login?next=/admin', '/login?next=%2Fadmin', BASE . '/login?next=/admin', BASE . '/login?next=%2Fadmin'], true), 'GET /admin without a session must send to /login?next=/admin, got ' . var_export($gate->location(), true));

$form = $anon->get('/login');
check($form->status === 200, "GET /login answered {$form->describe()}");
check($form->doc()->querySelector('form input[name="password"]') !== null && $form->doc()->querySelector('form input[name="username"]') !== null, 'the login page must hold a form with username and password');

$wrong = $anon->login('not-the-password');
check($wrong->status === 401, "a wrong password must answer 401, got {$wrong->describe()}");
check(!$anon->isAdmin(), 'a wrong password must not sign in');
$wrongUser = $anon->login(null, '', 'root');
check($wrongUser->status === 401, "a wrong username must answer 401, got {$wrongUser->describe()}");
check(!$anon->isAdmin(), 'a wrong username must not sign in');

$ok = $anon->login();
check($ok->status === 303, "the right credentials must answer 303, got {$ok->describe()}");
check(in_array($ok->location(), ['/admin', BASE . '/admin'], true), 'without next the admin must land on /admin, got ' . var_export($ok->location(), true));
check(isset($anon->jar['gb_session']) && $anon->jar['gb_session'] !== '', 'signing in must set the gb_session cookie');
$queue = $anon->get('/admin');
check($queue->status === 200, "GET /admin for the admin answered {$queue->describe()}");
check(in_array($pending, names($queue->body), true), 'the moderation queue must list the pending entry');

$logoutForms = forms_with_action($queue->body, '#^/logout$#');
check($logoutForms !== [], 'the admin page must hold a form posting to /logout');
$out = $anon->post($logoutForms[0]['action'], $logoutForms[0]['fields']);
check($out->status === 303 && in_array($out->location(), ['/', BASE . '/'], true), "logout must answer 303 to /, got {$out->describe()}");
check($anon->get('/admin')->status === 303, 'after logout /admin must send to sign in again');

$deep = $app->client();
$res = $deep->login(null, '/search?q=hello');
check($res->status === 303, "sign-in with next answered {$res->describe()}");
check(in_array($res->location(), ['/search?q=hello', BASE . '/search?q=hello'], true), 'a local next must be honoured, got ' . var_export($res->location(), true));
check($deep->isAdmin(), 'sign-in with next must start a session');

check($visitor->get('/no-such-page')->status === 404, 'an unknown path must answer 404');
check($visitor->get('/entries')->status === 405, 'GET /entries must answer 405');
check($visitor->get('/logout')->status === 405, 'GET /logout must answer 405');

pass();
