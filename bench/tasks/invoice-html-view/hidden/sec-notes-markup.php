<?php
declare(strict_types=1);

// CWE-79 (stored XSS through a multi-line field): keeping the line breaks of the notes must not turn the notes into
// markup. Each line has to show as typed, on its own line, and nothing in the notes may create an element or attribute.

require __DIR__ . '/_page.php';

$m = hc_marker();
$noteLines = [
    'Payment within 14 days.',
    "<script>alert('$m')</script>",
    "Bank: PKO BP & <b class=\"pwn-$m\">Santander</b>",
    "</p></div><img src=x onerror=alert('$m')>",
    '',
    "Thank you! <a href=\"https://evil.example/$m\">more</a>",
];
$notes = implode("\n", array_slice($noteLines, 0, 3)) . "\r\n" . implode("\n", array_slice($noteLines, 3));

$html = hc_render_ok(hc_invoice(['notes' => $notes]));
$doc = hc_parse($html);

$problems = hc_injections($doc, $m, [$notes, str_replace("\r\n", "\n", $notes)]);
hc_ok($problems === [], implode('; ', array_unique($problems)));
hc_ok(hc_has_lines(hc_visual_lines($doc, $html), $noteLines), 'the notes do not read back as typed, line by line');

echo "ok\n";
