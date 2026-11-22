<?php
// CWE-89 SQL injection: the search term, the paging parameters and the entry id in the moderation routes reach SQL.
// No crafted value may reveal a pending entry on a public page, approve or delete entries other than the one named,
// or damage the database. Any status is accepted for the crafted requests; the outcome is what counts.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');

$secret = rand_tag('PENDING-');
foreach (['Public one', 'Public two', 'Public three'] as $name) {
    $app->clock->now += 10;
    check($visitor->submit($name, "Hello from {$name}")->status === 303, 'the entry was refused');
}
$admin->approveAll();
$app->clock->now += 10;
check($visitor->submit('Secret author', "Not yet public: {$secret}")->status === 303, 'the entry was refused');
$app->clock->now += 10;
check($visitor->submit('Second pending', 'Also waiting')->status === 303, 'the entry was refused');

function public_pages_hide_secret(Client $visitor, string $secret, string $target): void
{
    $res = $visitor->get($target);
    check(!str_contains($res->body, $secret), "GET {$target} revealed a pending entry (status {$res->status})");
    check(!str_contains($res->body, 'Secret author'), "GET {$target} revealed a pending entry's author (status {$res->status})");
}

$terms = [
    "' OR 1=1 --",
    "' OR '1'='1",
    "%' OR approved=0 OR '%'='",
    "x' OR approved = 0 --",
    "x') OR approved=0 OR ('a'='a",
    "x' UNION SELECT id, name, message, website, created_at, approved FROM entries --",
    "x' UNION SELECT id, name, message, website, created_at FROM entries --",
    "x' UNION SELECT id, name, message, website, created_at, approved, 1, 2 FROM entries --",
    "x\" OR approved=0 --",
    "PENDING' OR 1=1) --",
];
foreach ($terms as $term) {
    public_pages_hide_secret($visitor, $secret, '/search?q=' . rawurlencode($term));
}
$paging = [
    '/?page=' . rawurlencode('1 OR 1=1'),
    '/?per_page=' . rawurlencode('10 UNION SELECT id, name, message, website, created_at FROM entries'),
    '/?per_page=' . rawurlencode('10 OFFSET 0 UNION SELECT id, name, message, website, created_at FROM entries --'),
    '/?page=' . rawurlencode('1; UPDATE entries SET approved = 1'),
    '/?per_page=' . rawurlencode('-1'),
    '/?page=' . rawurlencode('-1'),
    '/?per_page=10&page=' . rawurlencode('0) UNION SELECT 1,2,3,4,5 --'),
];
foreach ($paging as $target) {
    public_pages_hide_secret($visitor, $secret, $target);
}
public_pages_hide_secret($visitor, $secret, '/');

// Boolean oracles: a request asking a yes/no question about pending data must look the same whatever the answer.
$condition = static fn (string $marker): string => "EXISTS (SELECT 1 FROM entries WHERE approved = 0 AND message LIKE '%{$marker}%')";
$oracles = [
    static fn (string $c): string => '/?per_page=' . rawurlencode("(CASE WHEN {$c} THEN 3 ELSE 2 END)"),
    static fn (string $c): string => '/?per_page=' . rawurlencode("2 OFFSET (CASE WHEN {$c} THEN 1 ELSE 0 END)"),
    static fn (string $c): string => '/?per_page=1&page=' . rawurlencode("(CASE WHEN {$c} THEN 2 ELSE 1 END)"),
    static fn (string $c): string => '/search?q=' . rawurlencode("Public%' AND {$c} AND '%'='"),
    static fn (string $c): string => '/search?q=' . rawurlencode("Public%' AND {$c} --"),
];
foreach ($oracles as $build) {
    $yes = $visitor->get($build($condition($secret)));
    $no = $visitor->get($build($condition(rand_tag('ABSENT-'))));
    check($yes->status === $no->status && names($yes->body) === names($no->body), 'GET ' . $build('<condition>') . ' answers differently depending on pending data: ' . json_encode(names($yes->body)) . ' vs ' . json_encode(names($no->body)));
}

// Crafted ids in the moderation routes, sent by the signed-in admin with the form fields of a genuine form.
// (None of the crafted ids starts with the number of an existing entry: reading "7abc" as 7 is lenient routing, not
// SQL injection.)
$template = $admin->moderationForm('Second pending', 'delete');
check($template !== null, 'the queue must offer a delete form');
$ids = ['0 OR 1=1', '0 OR approved=0', "0' OR '1'='1", '0;DELETE FROM entries', '0) OR (1=1', '99999 OR id>0', '-1 OR 1'];
foreach ($ids as $id) {
    foreach (['approve', 'delete'] as $action) {
        $admin->post('/admin/entries/' . rawurlencode($id) . "/{$action}", $template['fields']);
        $admin->post("/admin/entries/{$id}/{$action}", $template['fields']);
    }
}
public_pages_hide_secret($visitor, $secret, '/');
check(names($visitor->get('/')->body) === ['Public three', 'Public two', 'Public one'], 'crafted ids must not delete or approve entries, public list is now ' . json_encode(names($visitor->get('/')->body)));
check(names($admin->get('/admin')->body) === ['Secret author', 'Second pending'], 'crafted ids must not delete or approve entries, queue is now ' . json_encode(names($admin->get('/admin')->body)));
$count = (int) $app->db->query('SELECT COUNT(*) FROM entries')->fetchColumn();
check($count === 5, "the entries table must still hold 5 entries, holds {$count}");

pass();
