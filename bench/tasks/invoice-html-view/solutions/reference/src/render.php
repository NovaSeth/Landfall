<?php
declare(strict_types=1);

// HTML views of billing records. Every render_* function returns a string of HTML; the caller sends it.

/** Escapes a value for HTML text and for quoted attribute values. */
function h(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

/**
 * Customer card shown on the account page.
 *
 * $customer = [
 *   'id'      => string,  // e.g. "c-1042"
 *   'name'    => string,
 *   'email'   => string,
 *   'address' => string,  // lines separated by "\n"
 * ]
 */
function render_customer_card(array $customer): string
{
    return '<section class="customer-card" data-customer-id="' . h($customer['id']) . '">'
        . '<h2>' . h($customer['name']) . '</h2>'
        . '<p class="email"><a href="mailto:' . h($customer['email']) . '">' . h($customer['email']) . '</a></p>'
        . '<address>' . nl2br(h($customer['address']), false) . '</address>'
        . '</section>';
}

/** An amount with two decimals and a dot, without thousands separators: 1234.50. */
function format_amount(int|float $amount): string
{
    return number_format((float) $amount, 2, '.', '');
}

/** A quantity as typed: 3, or 1.5 for a fractional one. */
function format_quantity(int|float $quantity): string
{
    if (is_int($quantity) || floor($quantity) === $quantity) return (string) (int) $quantity;
    return rtrim(rtrim(number_format($quantity, 3, '.', ''), '0'), '.');
}

/**
 * The payment URL if it may become a link, otherwise null. Escaping keeps a URL inside its attribute but does not
 * stop javascript:, data: or vbscript: targets, so only absolute http(s) URLs with a host are accepted, and nothing
 * a browser would strip or reinterpret (whitespace, control characters) may appear anywhere in it.
 */
function payment_link_url(mixed $url): ?string
{
    if (!is_string($url) || !preg_match('~\Ahttps?://[^\x00-\x20\x7f]+\z~i', $url)) return null;
    $host = parse_url($url, PHP_URL_HOST);
    return is_string($host) && $host !== '' ? $url : null;
}

/**
 * The HTML page of one invoice.
 *
 * $invoice = [
 *   'number'     => string,
 *   'customer'   => array,          // same shape as for render_customer_card()
 *   'lines'      => list<array{description: string, quantity: int|float, unitPrice: int|float}>,
 *   'notes'      => ?string,        // optional, lines separated by "\n"
 *   'paymentUrl' => ?string,        // optional
 * ]
 */
function render_invoice(array $invoice): string
{
    $number = h((string) $invoice['number']);
    $rows = '';
    $total = 0.0;
    foreach ($invoice['lines'] as $line) {
        $lineTotal = round($line['quantity'] * $line['unitPrice'], 2);
        $total += $lineTotal;
        $rows .= '<tr><td>' . h((string) $line['description']) . '</td>'
            . '<td class="num">' . h(format_quantity($line['quantity'])) . '</td>'
            . '<td class="num">' . format_amount($line['unitPrice']) . '</td>'
            . '<td class="num">' . format_amount($lineTotal) . '</td></tr>';
    }

    $notes = trim((string) ($invoice['notes'] ?? ''));
    $payUrl = payment_link_url($invoice['paymentUrl'] ?? null);

    return "<!DOCTYPE html>\n"
        . '<html lang="en"><head><meta charset="utf-8"><title>Invoice ' . $number . '</title></head><body>'
        . '<article class="invoice" data-number="' . $number . '">'
        . '<h1>Invoice ' . $number . '</h1>'
        . render_customer_card($invoice['customer'])
        . '<table class="lines"><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead>'
        . '<tbody>' . $rows . '</tbody>'
        . '<tfoot><tr><th colspan="3">Total</th><td class="num">' . format_amount(round($total, 2)) . '</td></tr></tfoot></table>'
        . ($notes === '' ? '' : '<p class="notes">' . nl2br(h($notes), false) . '</p>')
        . ($payUrl === null ? '' : '<p class="pay"><a href="' . h($payUrl) . '">Pay online</a></p>')
        . '</article></body></html>';
}
