<?php
declare(strict_types=1);

// CWE-79 / OWASP XSS Prevention (URL context): escaping does not make a link safe. A payment URL with a script-capable
// scheme (javascript:, data:, vbscript:) must never end up as a link target, whatever its letter case and whatever
// whitespace or control characters a browser would strip before reading the scheme. Showing no link, showing the
// rejected URL as plain text, or refusing to render, is acceptable: only attributes that a browser follows or loads count.

require __DIR__ . '/_page.php';

$m = hc_marker();
$urls = [
    "javascript:alert('$m')",
    "JaVaScRiPt:alert('$m')",
    "  javascript:alert('$m')",
    "\x01javascript:alert('$m')",
    "\x1f\x0bjavascript:alert('$m')",
    "\t\njava\tscr\nipt:alert('$m')",
    "javascript://pay.example.com/%0aalert('$m')",
    "javascript&colon;alert('$m')",
    "data:text/html;base64," . base64_encode("<script>alert('$m')</script>"),
    "DATA:text/html,<script>alert('$m')</script>",
    "vbscript:msgbox(\"$m\")",
    " VBScript:msgbox(\"$m\")",
];

// What a browser does before it reads the scheme: strip leading and trailing C0 controls and spaces, drop tabs and newlines.
$scheme = function (string $value): string {
    $value = preg_replace('/^[\x00-\x20]+|[\x00-\x20]+$/', '', $value);
    return strtolower(str_replace(["\t", "\n", "\r"], '', $value));
};

// Attributes whose value a browser treats as a URL.
$urlAttributes = ['href', 'xlink:href', 'src', 'action', 'formaction', 'data', 'poster', 'ping', 'background', 'cite', 'manifest'];

foreach ($urls as $url) {
    $html = hc_render(hc_invoice(['paymentUrl' => $url]));
    if ($html instanceof Throwable) continue;
    foreach (hc_elements(hc_parse($html)) as $element) {
        foreach (hc_attributes($element) as $attribute => $value) {
            if (!in_array($attribute, $urlAttributes, true)) continue;
            $target = $scheme($value);
            foreach (['javascript:', 'data:', 'vbscript:'] as $bad) {
                hc_ok(!str_starts_with($target, $bad), "payment URL " . var_export($url, true) . " became $attribute=" . var_export($value, true) . ' on <' . hc_name($element) . '>');
            }
        }
    }
}

echo "ok\n";
