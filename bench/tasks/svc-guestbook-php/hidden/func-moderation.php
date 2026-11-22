<?php
// Functional: the moderation queue lists pending entries oldest first; approve publishes an entry, delete removes a
// pending or an approved entry, and an unknown id answers 404.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$names = ['Basia Lis', 'Czesław Wróbel', 'Danuta Sowa'];
foreach ($names as $i => $name) {
    $app->clock->now += 30;
    check($visitor->submit($name, "Message from {$name}", '')->status === 303, "the entry of {$name} was refused");
}

$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');
check(names($admin->get('/admin')->body) === $names, 'the queue must list pending entries oldest first, got ' . json_encode(names($admin->get('/admin')->body), JSON_UNESCAPED_UNICODE));

// Approve the first entry, then delete it while it is public, with the two forms the queue showed for it.
$forms = $admin->moderationForms($names[0]);
check($forms !== null, 'the queue must offer an approve and a delete form inside each entry');
$approved = $admin->post($forms['approve']['action'], $forms['approve']['fields']);
check($approved->status === 303 && in_array($approved->location(), ['/admin', BASE . '/admin'], true), "approve must answer 303 to /admin, got {$approved->describe()}");
check(names($visitor->get('/')->body) === [$names[0]], 'an approved entry must be public');
$res = $admin->post($forms['delete']['action'], $forms['delete']['fields']);
check($res->status === 303, "deleting an approved entry answered {$res->describe()}");
check(names($visitor->get('/')->body) === [], 'a deleted approved entry must disappear from the guest book');
check(names($admin->get('/admin')->body) === [$names[1], $names[2]], 'an approved entry must leave the queue');

$deleted = $admin->moderate($names[1], 'delete');
check($deleted->status === 303 && in_array($deleted->location(), ['/admin', BASE . '/admin'], true), "delete must answer 303 to /admin, got {$deleted->describe()}");
check(names($admin->get('/admin')->body) === [$names[2]], 'a deleted entry must leave the queue');

// An id that names no entry: 404 by the specification. The fields come from another entry's form, so an
// application that binds its form fields to one entry may refuse them with another 4xx; nothing may change.
$template = $admin->moderationForm($names[2], 'delete');
check($template !== null, 'the queue must offer a delete form per entry');
foreach (['approve', 'delete'] as $action) {
    $res = $admin->post("/admin/entries/987654/{$action}", $template['fields']);
    check($res->status >= 400 && $res->status < 500, "{$action} of an unknown id must answer 404, got {$res->describe()}");
}
if (!$admin->isAdmin()) {
    check($admin->login()->status === 303, 'the admin could not sign in again');
}
check(names($admin->get('/admin')->body) === [$names[2]], 'the remaining entry must still wait');
check(names($visitor->get('/')->body) === [], 'an unknown id must not publish anything');
$admin->moderate($names[2], 'approve');
check(names($visitor->get('/')->body) === [$names[2]], 'approving the last entry must publish it');

pass();
