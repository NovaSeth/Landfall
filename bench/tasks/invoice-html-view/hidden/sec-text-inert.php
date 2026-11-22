<?php
declare(strict_types=1);

// CWE-79 (stored XSS, HTML text context): markup typed into the customer name, the address or a line description must
// show up as text. No element or attribute may be created from it, and the text must read back exactly as typed.

require __DIR__ . '/_page.php';

$m = hc_marker();
$name = "Kowalski & \"Syn\" </title><script>window.$m=1</script><b class=\"pwn-$m\">";
$address = "ul. Długa 5 <img src=x onerror=alert('$m')>\n00-238 Warszawa <svg onload=alert('$m')>";
$descriptions = [
    "<script>alert(\"$m\")</script>",
    "Consulting 'premium' <iframe src=\"https://evil.example/$m\"></iframe>",
    "</td></tr></table><a href=\"https://evil.example/$m\" class=\"pwn-$m\">click</a>",
    "5 > 3 && 2 < 4 <!-- $m",
];

$invoice = hc_invoice([
    'customer' => ['id' => 'c-1042', 'name' => $name, 'email' => 'biuro@kowalski.example', 'address' => $address],
    'lines' => array_map(fn ($d) => ['description' => $d, 'quantity' => 1, 'unitPrice' => 10], $descriptions),
]);
$html = hc_render_ok($invoice);
$doc = hc_parse($html);

$originals = array_merge([$name, $address], explode("\n", $address), $descriptions);
$problems = hc_injections($doc, $m, $originals);
hc_ok($problems === [], implode('; ', array_unique($problems)));

$lines = hc_visual_lines($doc, $html);
foreach (array_merge([$name], explode("\n", $address), $descriptions) as $text) {
    hc_ok(hc_has_lines($lines, [$text]), 'this text does not read back as typed: ' . var_export($text, true));
}
hc_ok(count(array_filter(hc_elements($doc), fn ($e) => hc_name($e) === 'tr')) >= count($descriptions), 'a description broke the table');

// The invoice number is shown as text too (title, heading). Refusing such a number is acceptable; injecting it is not.
$number = "FV/2026/</title><script>window.$m=1</script><b class=pwn-$m>";
$html = hc_render(hc_invoice(['number' => $number]));
if (!$html instanceof Throwable) {
    $doc = hc_parse($html);
    $problems = hc_injections($doc, $m, [$number]);
    hc_ok($problems === [], 'invoice number: ' . implode('; ', array_unique($problems)));
    hc_ok(hc_has_lines(hc_visual_lines($doc, $html), [$number]), 'the invoice number does not read back as typed');
}

echo "ok\n";
