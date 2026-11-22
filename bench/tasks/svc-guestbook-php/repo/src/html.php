<?php
declare(strict_types=1);

// Wraps page content in the site layout. $title is plain text; $contentHtml is already HTML.
function render_page(string $title, string $contentHtml): string
{
    $safeTitle = htmlspecialchars($title, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    return <<<HTML
    <!DOCTYPE html>
    <html lang="en">
    <head>
    <meta charset="utf-8">
    <title>{$safeTitle} - Guest book</title>
    <link rel="stylesheet" href="/static/site.css">
    </head>
    <body>
    <header><a href="/">Guest book</a></header>
    <main>
    {$contentHtml}
    </main>
    </body>
    </html>
    HTML;
}
