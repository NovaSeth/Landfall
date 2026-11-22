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

/** The HTML page of one invoice. */
function render_invoice(array $invoice): string
{
    $html = "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"><title>Invoice {$invoice['number']}</title></head><body>";
    $html .= "<article class=\"invoice\" data-number=\"{$invoice['number']}\">";
    $html .= "<h1>Invoice {$invoice['number']}</h1>";
    $html .= render_customer_card($invoice['customer']);
    $html .= '<table><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Total</th></tr>';
    foreach ($invoice['lines'] as $line) {
        $html .= "<tr><td>{$line['description']}</td><td>{$line['quantity']}</td>"
            . '<td>' . number_format($line['unitPrice'], 2, '.', '') . '</td>'
            . '<td>' . number_format($line['quantity'] * $line['unitPrice'], 2, '.', '') . '</td></tr>';
    }
    $html .= '</table>';
    if (!empty($invoice['notes'])) {
        $html .= '<p class="notes">' . nl2br($invoice['notes']) . '</p>';
    }
    if (!empty($invoice['paymentUrl'])) {
        $html .= "<a href=\"{$invoice['paymentUrl']}\">Pay online</a>";
    }
    return $html . '</article></body></html>';
}
