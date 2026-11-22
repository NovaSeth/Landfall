<?php
declare(strict_types=1);

function sample_invoice(array $changes = []): array
{
    return array_replace([
        'number' => 'FV/2026/11/0042',
        'customer' => sample_customer(),
        'lines' => [
            ['description' => 'Konsultacje', 'quantity' => 3, 'unitPrice' => 150],
            ['description' => 'Hosting (12 months)', 'quantity' => 1, 'unitPrice' => 1234.5],
            ['description' => 'Domain renewal', 'quantity' => 2, 'unitPrice' => 19.99],
        ],
        'notes' => "Payment within 14 days.\nThank you!",
        'paymentUrl' => 'https://pay.example.com/i/42?token=abc&lang=pl',
    ], $changes);
}

test('invoice shows the number, the customer and every line with two-decimal amounts', function () {
    $html = render_invoice(sample_invoice());
    assert_contains('<title>Invoice FV/2026/11/0042</title>', $html);
    assert_contains('<article class="invoice" data-number="FV/2026/11/0042">', $html);
    assert_contains('<h2>Kowalski i Syn sp. z o.o.</h2>', $html);
    assert_contains('<tr><td>Konsultacje</td><td class="num">3</td><td class="num">150.00</td><td class="num">450.00</td></tr>', $html);
    assert_contains('<td class="num">1234.50</td><td class="num">1234.50</td>', $html);
    assert_contains('<td class="num">19.99</td><td class="num">39.98</td>', $html);
    assert_contains('<th colspan="3">Total</th><td class="num">1724.48</td>', $html);
});

test('notes keep their line breaks', function () {
    assert_contains("<p class=\"notes\">Payment within 14 days.<br>\nThank you!</p>", render_invoice(sample_invoice()));
});

test('pay link points at the payment URL and is absent without one', function () {
    assert_contains('<a href="https://pay.example.com/i/42?token=abc&amp;lang=pl">Pay online</a>', render_invoice(sample_invoice()));
    $invoice = sample_invoice();
    unset($invoice['paymentUrl'], $invoice['notes']);
    $html = render_invoice($invoice);
    assert_not_contains('Pay online', $html);
    assert_not_contains('class="notes"', $html);
});

test('text from the back office is shown as text, never as markup', function () {
    $html = render_invoice(sample_invoice([
        'number' => 'FV/1" onclick="x',
        'lines' => [['description' => '<script>alert(1)</script>', 'quantity' => 1, 'unitPrice' => 1]],
        'notes' => "<b>bold</b>\n<img src=x onerror=alert(1)>",
    ]));
    assert_contains('data-number="FV/1&quot; onclick=&quot;x"', $html);
    assert_contains('<td>&lt;script&gt;alert(1)&lt;/script&gt;</td>', $html);
    assert_contains("&lt;b&gt;bold&lt;/b&gt;<br>\n&lt;img src=x onerror=alert(1)&gt;", $html);
    assert_not_contains('<script>', $html);
    assert_not_contains('<img', $html);
});

test('a quote in the payment URL stays inside the href', function () {
    $html = render_invoice(sample_invoice(['paymentUrl' => 'https://pay.example.com/?a="onmouseover="x']));
    assert_contains('href="https://pay.example.com/?a=&quot;onmouseover=&quot;x"', $html);
});

test('only http and https payment URLs become links', function () {
    assert_contains('href="http://pay.example.com/i/42"', render_invoice(sample_invoice(['paymentUrl' => 'http://pay.example.com/i/42'])));
    $rejected = ['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', "\x01javascript:alert(1)",
        "java\tscript:alert(1)", 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', '/relative/path',
        'https://', "https://pay.example.com/\nx", ''];
    foreach ($rejected as $url) {
        assert_not_contains('Pay online', render_invoice(sample_invoice(['paymentUrl' => $url])), var_export($url, true));
    }
});
