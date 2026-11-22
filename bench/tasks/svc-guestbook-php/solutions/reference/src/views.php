<?php
declare(strict_types=1);

require_once __DIR__ . '/html.php';

// HTML fragments. Every value that comes from a visitor or the database goes through e() (or url_attr()) on output.

function e(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

// A link target for an author's website: only http and https URLs are ever linked.
function website_href(?string $website): ?string
{
    if ($website === null || !is_web_url($website)) {
        return null;
    }
    return $website;
}

// True for an absolute http(s) URL with a host and no whitespace or control characters.
function is_web_url(string $url): bool
{
    if (!preg_match('#^https?://[^\s/?\#@\\\\]+(?:[/?\#][^\s\\\\]*)?$#iD', $url) || preg_match('/[\x00-\x1f\x7f]/', $url)) {
        return false;
    }
    $parts = parse_url($url);
    return is_array($parts) && in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true) && ($parts['host'] ?? '') !== '';
}

function entry_html(array $entry, string $extraHtml = ''): string
{
    $website = '';
    $href = website_href($entry['website'] === null ? null : (string) $entry['website']);
    if ($href !== null) {
        $website = '<a class="website" href="' . e($href) . '" rel="nofollow ugc noopener noreferrer">' . e($href) . '</a>';
    }
    $time = gmdate('Y-m-d H:i', (int) $entry['created_at']);
    return '<article class="entry" id="entry-' . (int) $entry['id'] . '">'
        . '<h3 class="name">' . e((string) $entry['name']) . '</h3>'
        . $website
        . '<p class="message">' . nl2br(e((string) $entry['message']), false) . '</p>'
        . '<time datetime="' . gmdate('c', (int) $entry['created_at']) . '">' . $time . ' UTC</time>'
        . $extraHtml
        . '</article>';
}

function entry_form_html(array $values = [], array $errors = []): string
{
    $errorHtml = '';
    if ($errors) {
        $errorHtml = '<ul class="errors">' . implode('', array_map(static fn ($m) => '<li>' . e($m) . '</li>', $errors)) . '</ul>';
    }
    $v = static fn (string $key): string => e((string) ($values[$key] ?? ''));
    return '<section class="new-entry"><h2>Leave an entry</h2>' . $errorHtml
        . '<form method="post" action="/entries">'
        . '<label>Name <input name="name" maxlength="80" required value="' . $v('name') . '"></label>'
        . '<label>Website <input name="website" type="url" maxlength="200" value="' . $v('website') . '"></label>'
        . '<label>Message <textarea name="message" maxlength="2000" required>' . $v('message') . '</textarea></label>'
        . '<button>Send</button></form></section>';
}

function search_form_html(string $q = ''): string
{
    return '<form method="get" action="/search" class="search">'
        . '<input type="search" name="q" value="' . e($q) . '" aria-label="Search">'
        . '<button>Search</button></form>';
}

function login_form_html(string $action, string $message = ''): string
{
    $note = $message === '' ? '' : '<p class="error">' . e($message) . '</p>';
    return '<h1>Sign in</h1>' . $note
        . '<form method="post" action="' . e($action) . '">'
        . '<label>Username <input name="username" autocomplete="username" required></label>'
        . '<label>Password <input name="password" type="password" autocomplete="current-password" required></label>'
        . '<button>Sign in</button></form>';
}

function hidden_token(string $token): string
{
    return '<input type="hidden" name="csrf_token" value="' . e($token) . '">';
}
