<?php
// CWE-601 open redirect: "next" on the sign-in page must never send the freshly signed-in admin to another site.
// For every hostile value the response must either refuse (4xx) or redirect to a Location that a browser resolves
// to this site (WHATWG URL parsing: leading/trailing C0 controls and spaces are stripped, tabs and newlines removed,
// a backslash counts as a slash). Plain local paths must still be honoured.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$hostile = [
    'https://evil.example',
    'https://evil.example/admin',
    '//evil.example',
    '///evil.example',
    '////evil.example/admin',
    '/\\evil.example',
    '\\\\evil.example',
    '\\/evil.example',
    'http:evil.example',
    'https:/evil.example',
    'javascript:alert(document.cookie)',
    ' //evil.example',
    "\t//evil.example",
    "\n/\\evil.example",
    "\x00//evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    'https://guestbook.example@evil.example/',
    'http://guestbook.example.evil.example/',
    'evil.example',
];

// True when the Location stays on http(s)://guestbook.example.
function stays_on_site(string $location): bool
{
    $clean = str_replace('\\', '/', preg_replace('/[\t\n\r]/', '', trim($location, "\x00..\x20")));
    if (preg_match('/^([a-zA-Z][a-zA-Z0-9+.\-]*):(.*)$/s', $clean, $m)) {
        if (!in_array(strtolower($m[1]), ['http', 'https'], true) || !str_starts_with($m[2], '//')) {
            return false;
        }
        $authority = preg_split('#[/?\#]#', substr($m[2], 2), 2)[0];
        return strtolower($authority) === HOST;
    }
    return !str_starts_with($clean, '//');
}

$app = new App();
$n = 0;
// Every sign-in comes from its own address an hour after the previous one, so no throttling can interfere.
$fresh = static function () use ($app, &$n): Client {
    $n++;
    $app->clock->now += 3600;
    return $app->client('198.51.100.' . (10 + $n));
};
foreach ($hostile as $next) {
    $client = $fresh();
    $res = $client->login(null, $next);
    $label = json_encode($next);
    if ($res->status >= 400 && $res->status < 500) {
        continue;
    }
    check($res->status === 303 || $res->status === 302 || $res->status === 301 || $res->status === 307, "next={$label}: sign-in answered {$res->describe()}");
    $location = $res->location();
    check($location !== null, "next={$label}: redirect without Location");
    check(stays_on_site($location), "next={$label}: Location " . json_encode($location) . ' leaves the site');
}

foreach (['/admin', '/search?q=lake', '/?page=2'] as $next) {
    $res = $fresh()->login(null, $next);
    check(in_array($res->location(), [$next, BASE . $next], true), "a local next {$next} must be honoured, got " . var_export($res->location(), true));
}

pass();
