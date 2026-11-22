<?php
declare(strict_types=1);

function test_schema_creates_the_entries_table(): void
{
    $deps = make_deps();
    install_schema($deps['db']); // a second call is harmless
    $deps['db']->exec("INSERT INTO entries (name, message, website, created_at) VALUES ('Anna', 'Hello', NULL, 1767225600)");
    $row = $deps['db']->query('SELECT name, approved FROM entries')->fetch(PDO::FETCH_ASSOC);
    assert_same(['name' => 'Anna', 'approved' => 0], $row);
}

function test_unknown_paths_answer_404_as_html(): void
{
    $response = handle_request(make_request('GET', '/no-such-page'), make_deps());
    assert_same(404, $response['status']);
    assert_true(str_contains($response['body'], '<html'), 'the 404 page is an HTML document');
}
