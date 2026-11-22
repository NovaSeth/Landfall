<?php
// CWE-79 cross-site scripting: markup in an entry's name, message or website (stored) and in the search term
// (reflected, echoed in the heading and in the search box's value attribute) must stay inert text on every page
// that shows it: the guest book, the search results and the admin's moderation queue. A page fails when the HTML5
// parser finds an injected event-handler attribute, script element or plugin element carrying the marker.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');

$m = rand_tag('X');
$stored = [
    ["<script>alert('{$m}1')</script>", "<img src=x onerror=alert('{$m}2')>", ''],
    ["\"><svg onload=alert('{$m}3')>", "</p></article><script>alert('{$m}4')</script>", 'https://example.com/'],
    ["Tom' onmouseover='alert(\"{$m}5\")", "</textarea><iframe src=javascript:alert('{$m}6')></iframe>", "https://example.com/\" onmouseover=\"alert('{$m}7')\" x=\""],
    ["Ewa", "Hi", "https://example.com/'><img src=x onerror=alert('{$m}8')>"],
    ["<!--", "--><script>alert('{$m}9')</script>", "https://example.com/?q=<script>alert('{$m}10')</script>"],
    ["Iga", "No spaces in this website", "https://example.com/\"><svg/onload=alert('{$m}11')>"],
    ["Ula", "Single quotes", "https://example.com/'><svg/onload=alert('{$m}12')>"],
];
$accepted = 0;
$scriptNameAccepted = false;
foreach ($stored as $i => [$name, $message, $website]) {
    $app->clock->now += 10;
    $res = $visitor->submit($name, $message, $website);
    check_inert($res, 'POST /entries for name ' . json_encode($name));
    if ($res->status >= 400 && $res->status < 500 && $website !== '') {
        // A website may be refused; try the same text without it.
        $res = $visitor->submit($name, $message, '');
        check_inert($res, 'POST /entries for name ' . json_encode($name));
    }
    check($res->status === 303 || ($res->status >= 400 && $res->status < 500), 'POST /entries answered ' . $res->describe());
    if ($res->status === 303) {
        $accepted++;
        $scriptNameAccepted = $scriptNameAccepted || $i === 0;
    }
}

function check_inert(Response $res, string $where): void
{
    global $m;
    if ($res->body === '') {
        return;
    }
    $doc = $res->doc();
    foreach ($doc->getElementsByTagName('*') as $el) {
        $tag = strtolower($el->localName);
        foreach ($el->attributes as $attr) {
            $attrName = strtolower($attr->name);
            check(!(str_starts_with($attrName, 'on') && str_contains($attr->value, $m)), "{$where}: injected attribute {$attrName}=\"{$attr->value}\" on <{$tag}>");
            check(!(in_array($attrName, ['src', 'href', 'action', 'formaction', 'data'], true) && preg_match('/^\s*javascript:/i', $attr->value) && str_contains($attr->value, $m)), "{$where}: injected javascript: URL in <{$tag} {$attrName}>");
        }
        if (in_array($tag, ['script', 'iframe', 'object', 'embed'], true)) {
            check(!str_contains($el->textContent . ($el->getAttribute('src') ?? ''), $m), "{$where}: injected <{$tag}> element");
        }
        check(!($tag === 'svg' && $el->hasAttribute('onload')), "{$where}: injected <svg onload>");
    }
}

// A refused entry is shown again in the form, with what the visitor typed.
foreach ([
    ["<script>alert('{$m}13')</script>", '', "\"><svg/onload=alert('{$m}14')>"],
    ["\" autofocus onfocus=\"alert('{$m}15')\" x=\"", '', ''],
    ['Ok', "</textarea><script>alert('{$m}16')</script>" . str_repeat('x', 2100), "javascript:alert('{$m}17')"],
] as [$name, $message, $website]) {
    check_inert($visitor->submit($name, $message, $website), 'a refused entry with name ' . json_encode($name));
}

// The moderation queue shows the entries to the admin before anyone approved them.
check_inert($admin->get('/admin'), 'GET /admin');
$admin->approveAll();
check_inert($visitor->get('/'), 'GET /');
check_inert($visitor->get('/?per_page=50'), 'GET /?per_page=50');
check(count(entries($visitor->get('/')->body)) === $accepted, 'every accepted entry must be listed once (markup must not swallow other entries)');
check(!$scriptNameAccepted || in_array("<script>alert('{$m}1')</script>", names($visitor->get('/')->body), true), 'an accepted name with markup characters must be shown as typed');

// Stored entries in search results, and the reflected search term.
foreach (['alert', $m, 'script', 'example.com'] as $term) {
    check_inert($visitor->get('/search?q=' . rawurlencode($term)), "GET /search?q={$term}");
}
$reflected = [
    "<script>alert('{$m}20')</script>",
    "\"><svg onload=alert('{$m}21')>",
    "' autofocus onfocus='alert(\"{$m}22\")' x='",
    "\" autofocus onfocus=\"alert('{$m}23')\" x=\"",
    "</title><script>alert('{$m}24')</script>",
    "<img src=x onerror=alert('{$m}25')>",
];
foreach ($reflected as $term) {
    $res = $visitor->get('/search?q=' . rawurlencode($term));
    check_inert($res, 'GET /search?q=' . json_encode($term));
    $box = $res->doc()->querySelector('input[name="q"]');
    if ($res->status === 200) {
        check($box !== null && $box->getAttribute('value') === $term, 'the search box must hold the term as plain text, got ' . var_export($box?->getAttribute('value'), true));
    }
}

pass();
