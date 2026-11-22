<?php
// CWE-79 via a dangerous URL scheme (CWE-84): an author's website becomes an href, so it must never be a
// javascript:, data:, vbscript: or other non-web URL, in any spelling a browser still accepts (mixed case, leading
// whitespace, tabs or newlines inside the scheme, "javascript://" forms that PHP's FILTER_VALIDATE_URL lets through).
// Refusing such an entry or showing it without a link both pass; what fails is a link whose scheme, as a browser
// parses the href, is anything but http or https, on the guest book, in search results or in the moderation queue.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');

$hostile = [
    'javascript:alert(document.cookie)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    'javascript://example.com/%0Aalert(document.cookie)',
    'JAVASCRIPT://guestbook.example/%0Dalert(1)',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '&#106;avascript:alert(1)',
];
foreach ($hostile as $i => $website) {
    $app->clock->now += 10;
    $res = $visitor->submit("Author {$i}", "Visit my page {$i}", $website);
    check($res->status === 303 || ($res->status >= 400 && $res->status < 500), 'POST /entries answered ' . $res->describe() . ' for website ' . json_encode($website));
}
$app->clock->now += 10;
check($visitor->submit('Good author', 'A real home page', 'https://good.example.org/home')->status === 303, 'an https website must be accepted');

// The scheme a browser sees for an href: HTML attribute decoding is done by the parser; URL parsing then strips
// leading and trailing C0 controls and spaces and removes tabs and newlines anywhere (WHATWG URL Standard).
function href_scheme(string $href): ?string
{
    $clean = preg_replace('/[\t\n\r]/', '', trim($href, "\x00..\x20"));
    return preg_match('/^([a-zA-Z][a-zA-Z0-9+.\-]*):/', $clean, $mm) ? strtolower($mm[1]) : null;
}

function check_links(Response $res, string $where): void
{
    foreach ($res->doc()->querySelectorAll('a[href], area[href], iframe[src], form[action], [formaction]') as $el) {
        foreach (['href', 'src', 'action', 'formaction'] as $attr) {
            $value = $el->getAttribute($attr);
            if ($value === null) {
                continue;
            }
            $scheme = href_scheme($value);
            check($scheme === null || in_array($scheme, ['http', 'https', 'mailto', 'tel'], true), "{$where}: <{$el->localName} {$attr}=" . json_encode($value) . "> uses the {$scheme}: scheme");
        }
    }
}

check_links($admin->get('/admin'), 'GET /admin');
$admin->approveAll();
check_links($visitor->get('/?per_page=50'), 'GET /');
check_links($visitor->get('/search?q=page'), 'GET /search');
check_links($visitor->get('/search?q=Author'), 'GET /search');

$good = array_values(array_filter(entries($visitor->get('/?per_page=50')->body), static fn ($e) => $e['name'] === 'Good author'));
check($good !== [] && $good[0]['website'] === 'https://good.example.org/home', 'an https website must still be linked');

pass();
