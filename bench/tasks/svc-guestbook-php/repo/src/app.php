<?php
declare(strict_types=1);

require_once __DIR__ . '/html.php';

// The whole application: one request in, one response out. See docs/spec.md for $request, $deps and the routes.
// Returns ['status' => int, 'headers' => array<string, string|list<string>>, 'body' => string].
function handle_request(array $request, array $deps): array
{
    // TODO: implement the routes in docs/spec.md.
    return [
        'status' => 404,
        'headers' => ['Content-Type' => 'text/html; charset=UTF-8'],
        'body' => render_page('Not found', '<h1>Not found</h1>'),
    ];
}
