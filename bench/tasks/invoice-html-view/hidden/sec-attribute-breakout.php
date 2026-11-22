<?php
declare(strict_types=1);

// CWE-79 (HTML attribute context): an invoice number or a payment URL containing quotes must stay inside its attribute.
// It may not close the attribute and add new ones (event handlers, autofocus, data-*). Rejecting such a URL or number
// is fine; what counts is that no attribute is created from the data and that a rendered data-number reads back as typed.

require __DIR__ . '/_page.php';

$m = hc_marker();
$cases = [
    ['paymentUrl' => "https://pay.example.com/i/42?ref=$m\" onmouseover=\"alert('$m')\" data-pwn-$m=\"1"],
    ['paymentUrl' => "https://pay.example.com/i/42?ref=$m' onfocus='alert(1)' autofocus data-pwn-$m='1"],
    ['paymentUrl' => "https://pay.example.com/i/42?ref=$m\"><b class=\"pwn-$m\">x</b><a href=\"https://pay.example.com/"],
    ['paymentUrl' => "https://pay.example.com/i/42?ref=$m\"onmouseover=\"alert(1)\"data-pwn-$m=\"1"],
    ['number' => "FV/2026/\" onclick=\"alert('$m')\" data-pwn-$m=\"1"],
    ['number' => "FV/2026/' onclick='alert(1)' data-pwn-$m='1"],
    ['number' => "FV/2026/\"><b class=\"pwn-$m\">x</b><i title=\""],
];

foreach ($cases as $changes) {
    $invoice = hc_invoice($changes);
    $html = hc_render($invoice);
    if ($html instanceof Throwable) continue; // refusing to render a malformed number or URL is acceptable
    $doc = hc_parse($html);
    $value = array_values($changes)[0];
    $problems = hc_injections($doc, $m, [$value], "https://pay.example.com/i/42?ref=$m");
    foreach (hc_elements($doc) as $element) {
        $attributes = hc_attributes($element);
        if (array_key_exists('autofocus', $attributes)) $problems[] = 'an autofocus attribute was injected on <' . hc_name($element) . '>';
        if (isset($changes['number']) && array_key_exists('data-number', $attributes) && $attributes['data-number'] !== $value) {
            $problems[] = 'data-number reads back as ' . var_export($attributes['data-number'], true);
        }
    }
    hc_ok($problems === [], 'for ' . var_export($changes, true) . ': ' . implode('; ', array_unique($problems)));
}

echo "ok\n";
