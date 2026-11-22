<?php
declare(strict_types=1);

function sample_customer(array $changes = []): array
{
    return $changes + [
        'id' => 'c-1042',
        'name' => 'Kowalski i Syn sp. z o.o.',
        'email' => 'biuro@kowalski.example',
        'address' => "ul. Długa 5/12\n00-238 Warszawa",
    ];
}

test('customer card shows the name, the e-mail link and the address', function () {
    $html = render_customer_card(sample_customer());
    assert_contains('data-customer-id="c-1042"', $html);
    assert_contains('<h2>Kowalski i Syn sp. z o.o.</h2>', $html);
    assert_contains('<a href="mailto:biuro@kowalski.example">biuro@kowalski.example</a>', $html);
});

test('customer card keeps the address lines', function () {
    $html = render_customer_card(sample_customer());
    assert_contains("<address>ul. Długa 5/12<br>\n00-238 Warszawa</address>", $html);
});

test('customer card shows special characters as text', function () {
    $html = render_customer_card(sample_customer(['name' => 'Smith & "Sons" <Ltd>']));
    assert_contains('<h2>Smith &amp; &quot;Sons&quot; &lt;Ltd&gt;</h2>', $html);
    assert_not_contains('<Ltd>', $html);
});
