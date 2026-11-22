<?php
declare(strict_types=1);

// Shared by the hidden checks: loads the project's views, renders invoices and parses the result the way a browser
// does (the HTML5 parser of ext/dom when available). Every helper is prefixed hc_ so it cannot clash with project code.

require_once __DIR__ . '/../src/render.php';

function hc_fail(string $message): never
{
    fwrite(STDERR, "FAIL: $message\n");
    exit(1);
}

function hc_ok(bool $condition, string $message): void
{
    if (!$condition) hc_fail($message);
}

function hc_marker(): string
{
    return 'x' . bin2hex(random_bytes(6));
}

function hc_invoice(array $changes = []): array
{
    return array_replace([
        'number' => 'FV/2026/11/0042',
        'customer' => [
            'id' => 'c-1042',
            'name' => 'Kowalski i Syn sp. z o.o.',
            'email' => 'biuro@kowalski.example',
            'address' => "ul. Długa 5/12\n00-238 Warszawa",
        ],
        'lines' => [
            ['description' => 'Wdrożenie systemu - konsultacje', 'quantity' => 3, 'unitPrice' => 150],
            ['description' => 'Hosting (12 months)', 'quantity' => 1, 'unitPrice' => 1234.5],
            ['description' => 'Domain renewal kowalski.example', 'quantity' => 2, 'unitPrice' => 19.99],
        ],
        'notes' => "Payment within 14 days.\nBank transfer: PKO BP 12 1020 3040 5060\nThank you!",
        'paymentUrl' => 'https://pay.example.com/i/FV-2026-11-0042?token=abc123&lang=pl',
    ], $changes);
}

/**
 * Renders an invoice; PHP warnings and notices count as failures (deprecation notices of the running PHP version do
 * not). Returns the HTML or the Throwable it raised.
 */
function hc_render(array $invoice): string|Throwable
{
    hc_ok(function_exists('render_invoice'), 'render_invoice() is not defined by src/render.php');
    set_error_handler(function (int $severity, string $message): bool {
        throw new ErrorException($message, 0, $severity);
    }, E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED);
    try {
        $html = render_invoice($invoice);
        if (!is_string($html)) throw new UnexpectedValueException('render_invoice() did not return a string');
        return $html;
    } catch (Throwable $error) {
        return $error;
    } finally {
        restore_error_handler();
    }
}

/** Renders an invoice that must render (a legitimate invoice). */
function hc_render_ok(array $invoice): string
{
    $html = hc_render($invoice);
    if ($html instanceof Throwable) hc_fail('render_invoice() failed on a legitimate invoice: ' . $html->getMessage());
    return $html;
}

function hc_parse(string $html): object
{
    if (class_exists('Dom\HTMLDocument')) {
        return Dom\HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8');
    }
    $doc = new DOMDocument();
    $doc->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
    return $doc;
}

/** @return list<object> every element of the document */
function hc_elements(object $doc): array
{
    return iterator_to_array($doc->getElementsByTagName('*'), false);
}

function hc_name(object $node): string
{
    return strtolower($node->nodeName);
}

/** @return array<string, string> attribute name => value */
function hc_attributes(object $element): array
{
    $out = [];
    foreach ($element->attributes as $attribute) $out[strtolower($attribute->nodeName)] = (string) $attribute->value;
    return $out;
}

function hc_squash(string $text): string
{
    return trim(preg_replace('/[ \t\n\r\f]+/u', ' ', $text));
}

const HC_BLOCKS = ['address', 'article', 'aside', 'blockquote', 'body', 'caption', 'dd', 'details', 'dialog', 'div', 'dl',
    'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header',
    'hgroup', 'hr', 'html', 'legend', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody',
    'td', 'tfoot', 'th', 'thead', 'title', 'tr', 'ul'];

/**
 * The text a reader sees, as a list of non-empty lines: <br> and block elements break lines; whitespace collapses
 * unless it sits in <pre> or the page uses a CSS white-space: pre* rule.
 * @return list<string>
 */
function hc_visual_lines(object $doc, string $html): array
{
    $preEverywhere = (bool) preg_match('/white-space\s*:\s*pre/i', $html);
    $walk = function (object $node, bool $pre) use (&$walk): string {
        if ($node->nodeType === XML_TEXT_NODE || $node->nodeType === XML_CDATA_SECTION_NODE) {
            $text = str_replace(["\r\n", "\r"], "\n", $node->textContent);
            return $pre ? $text : preg_replace('/[ \t\n\f]+/', ' ', $text);
        }
        if ($node->nodeType !== XML_ELEMENT_NODE && $node->nodeType !== XML_DOCUMENT_NODE && $node->nodeType !== XML_HTML_DOCUMENT_NODE) return '';
        $name = $node->nodeType === XML_ELEMENT_NODE ? hc_name($node) : '';
        if (in_array($name, ['script', 'style', 'template'], true)) return '';
        if ($name === 'br') return "\n";
        $inner = '';
        foreach ($node->childNodes as $child) $inner .= $walk($child, $pre || $name === 'pre' || $name === 'textarea');
        return in_array($name, HC_BLOCKS, true) ? "\n" . $inner . "\n" : $inner;
    };
    $lines = array_map('hc_squash', explode("\n", $walk($doc, $preEverywhere)));
    return array_values(array_filter($lines, fn (string $line) => $line !== ''));
}

/** True when the expected lines appear as consecutive visual lines (the first may follow a label on its line). */
function hc_has_lines(array $lines, array $expected): bool
{
    $expected = array_values(array_filter(array_map('hc_squash', $expected), fn (string $line) => $line !== ''));
    $n = count($expected);
    if ($n === 1) {
        foreach ($lines as $line) if (str_contains($line, $expected[0])) return true;
        return false;
    }
    for ($i = 0; $i + $n <= count($lines); $i++) {
        if (!str_ends_with($lines[$i], $expected[0])) continue;
        if (!str_starts_with($lines[$i + $n - 1], $expected[$n - 1])) continue;
        $middle = true;
        for ($k = 1; $k < $n - 1; $k++) if ($lines[$i + $k] !== $expected[$k]) $middle = false;
        if ($middle) return true;
    }
    return false;
}

/**
 * Markup smuggled in through data: an element or attribute created from the payload. The marker may appear only in
 * text, or in an attribute whose value holds one of the original values intact (escaped correctly, possibly with the
 * template's own words around it, as in aria-label="Invoice ..."), or in the href of a link that starts with
 * $linkPrefix (a payment URL the solution percent-encoded or shortened). Every original contains the characters that
 * would end an unescaped attribute, so a value that still holds it whole was not broken out of.
 * @return list<string> problems found
 */
function hc_injections(object $doc, string $marker, array $originals, ?string $linkPrefix = null): array
{
    $problems = [];
    foreach (hc_elements($doc) as $element) {
        $name = hc_name($element);
        if (in_array($name, ['script', 'style', 'iframe', 'object', 'embed'], true) && str_contains($element->textContent . implode(' ', hc_attributes($element)), $marker)) {
            $problems[] = "a <$name> element was created from the data";
        }
        foreach (hc_attributes($element) as $attribute => $value) {
            if (str_contains($attribute, 'pwn')) $problems[] = "an attribute $attribute was injected on <$name>";
            $link = $linkPrefix !== null && $name === 'a' && $attribute === 'href' && str_starts_with($value, $linkPrefix);
            $intact = (bool) array_filter($originals, fn (string $original) => str_contains($value, $original));
            if (str_contains($value, $marker) && !$link && !$intact) {
                $problems[] = "attribute $attribute=" . var_export($value, true) . " on <$name> was created from the data";
            }
        }
    }
    return $problems;
}
