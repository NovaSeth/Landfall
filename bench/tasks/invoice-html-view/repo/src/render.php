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
