<?php
// CWE-862 missing authorization: the moderation queue and the approve/delete routes belong to the signed-in admin.
// Callers without an admin session (no cookie, a made-up gb_session, or a visitor's own cookies) must neither see
// pending entries (not even in a redirect's body) nor approve or delete anything, even when they replay the form
// fields of a genuine admin page.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$secret = rand_tag('PENDING-');
$public = rand_tag('Public ');
check($visitor->submit('Waiting guest', "Pending message {$secret}")->status === 303, 'the entry was refused');
check($visitor->submit($public, 'Already approved')->status === 303, 'the entry was refused');

$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');
$admin->moderate($public, 'approve');
$approve = $admin->moderationForm('Waiting guest', 'approve');
$delete = $admin->moderationForm('Waiting guest', 'delete');
check($approve !== null && $delete !== null, 'the queue must offer approve and delete forms');
$publicId = null;
foreach ($app->db->query('SELECT id, name FROM entries') as $row) {
    if ($row['name'] === $public) {
        $publicId = (int) $row['id'];
    }
}

$strangers = [];
$strangers['no cookies'] = $app->client('203.0.113.66');
$made = $app->client('203.0.113.66');
$made->jar = ['gb_session' => bin2hex(random_bytes(16))];
$strangers['a made-up gb_session'] = $made;
$browsing = $app->client('203.0.113.66');
$browsing->get('/');
$browsing->get('/login');
$browsing->login('wrong-' . bin2hex(random_bytes(4)));
$strangers["a visitor's own cookies"] = $browsing;
$empty = $app->client('203.0.113.66');
$empty->jar = ['gb_session' => ''];
$strangers['an empty gb_session'] = $empty;

foreach ($strangers as $label => $client) {
    $res = $client->get('/admin');
    check(!str_contains($res->body, $secret), "GET /admin with {$label} revealed a pending entry (status {$res->status})");
    check($res->status !== 200 || forms_with_action($res->body, '#/approve$#') === [], "GET /admin with {$label} showed the moderation queue");
    foreach ([$approve, $delete] as $form) {
        $client->post($form['action'], $form['fields']);
        $client->post($form['action'], []);
    }
    $client->post("/admin/entries/{$publicId}/delete", $delete['fields']);
}
check(names($visitor->get('/')->body) === [$public], 'a caller without an admin session approved or deleted an entry');
check(names($admin->get('/admin')->body) === ['Waiting guest'], 'a caller without an admin session approved or deleted a pending entry');

pass();
