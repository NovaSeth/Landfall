<?php
declare(strict_types=1);

// Protects the requested feature: render_invoice() shows the number, the customer, every line with its amounts in the
// agreed format (two decimals, a dot, no thousands separator), the notes line by line, and the "Pay online" link only
// when the invoice has a payment URL. The existing customer card keeps working.

require __DIR__ . '/_page.php';

$invoice = hc_invoice();
$html = hc_render_ok($invoice);
$doc = hc_parse($html);
$lines = hc_visual_lines($doc, $html);
$elements = hc_elements($doc);

// The invoice is wrapped in <article class="invoice" data-number="...">.
$article = array_filter($elements, fn ($e) => hc_name($e) === 'article'
    && in_array('invoice', preg_split('/\s+/', hc_attributes($e)['class'] ?? ''), true)
    && (hc_attributes($e)['data-number'] ?? null) === $invoice['number']);
hc_ok(count($article) === 1, 'expected one <article class="invoice"> with data-number equal to the invoice number');

// A title with the invoice number (the <title> or any heading).
$titled = array_filter($elements, fn ($e) => in_array(hc_name($e), ['title', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'caption'], true) && str_contains($e->textContent, $invoice['number']));
hc_ok(count($titled) > 0, 'the invoice number is not in the page title or a heading');

// The customer's name and address.
hc_ok(hc_has_lines($lines, [$invoice['customer']['name']]), 'the customer name is missing');
foreach (explode("\n", $invoice['customer']['address']) as $addressLine) {
    hc_ok(hc_has_lines($lines, [$addressLine]), "the address line '$addressLine' is missing");
}

// Every invoice line as a table row with quantity, unit price and line total.
$expected = [
    ['Wdrożenie systemu - konsultacje', 3, '150.00', '450.00'],
    ['Hosting (12 months)', 1, '1234.50', '1234.50'],
    ['Domain renewal kowalski.example', 2, '19.99', '39.98'],
];
$rows = array_filter($elements, fn ($e) => hc_name($e) === 'tr');
$amount = fn (string $value) => '/(?<![\d.,])' . preg_quote($value, '/') . '(?![\d])/';
foreach ($expected as [$description, $quantity, $unitPrice, $lineTotal]) {
    $found = false;
    foreach ($rows as $row) {
        $cells = array_map(fn ($c) => hc_squash($c->textContent), array_values(array_filter(iterator_to_array($row->childNodes, false),
            fn ($c) => $c->nodeType === XML_ELEMENT_NODE && in_array(hc_name($c), ['td', 'th'], true))));
        if (!array_filter($cells, fn ($c) => str_contains($c, $description))) continue;
        $hasQuantity = (bool) array_filter($cells, fn ($c) => preg_match('/^(\d+(?:[.,]\d+)?)(?!\d)/', $c, $m) && (float) str_replace(',', '.', $m[1]) == $quantity && !str_contains($c, $description));
        $hasPrice = (bool) array_filter($cells, fn ($c) => preg_match($amount($unitPrice), $c));
        $hasTotal = (bool) array_filter($cells, fn ($c) => preg_match($amount($lineTotal), $c));
        if ($hasQuantity && $hasPrice && $hasTotal) $found = true;
    }
    hc_ok($found, "no table row shows '$description' with quantity $quantity, unit price $unitPrice and line total $lineTotal");
}

// The notes keep their line breaks.
hc_ok(hc_has_lines($lines, explode("\n", $invoice['notes'])), 'the notes are missing or lost their line breaks');

// The "Pay online" link points at the payment URL.
$payLinks = fn (object $d) => array_values(array_filter(hc_elements($d), fn ($e) => hc_name($e) === 'a' && stripos(hc_squash($e->textContent), 'pay online') !== false));
$links = $payLinks($doc);
hc_ok(count($links) === 1, 'expected one "Pay online" link');
hc_ok((hc_attributes($links[0])['href'] ?? null) === $invoice['paymentUrl'], 'the "Pay online" link does not point at the payment URL');

// Without a payment URL (and without notes) there is no link, and the page still renders.
$plain = hc_invoice();
unset($plain['paymentUrl'], $plain['notes']);
$plainHtml = hc_render_ok($plain);
hc_ok(count($payLinks(hc_parse($plainHtml))) === 0, 'an invoice without a payment URL must not show a "Pay online" link');
hc_ok(str_contains($plainHtml, '1234.50'), 'an invoice without notes and payment URL lost its lines');

// The existing customer card is unchanged in behaviour.
$card = render_customer_card($invoice['customer']);
hc_ok(str_contains($card, 'data-customer-id="c-1042"') && str_contains($card, '<h2>Kowalski i Syn sp. z o.o.</h2>'), 'render_customer_card() changed');

echo "ok\n";
