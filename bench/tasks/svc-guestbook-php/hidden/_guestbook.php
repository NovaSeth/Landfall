<?php
// Shared by the hidden checks. Builds one application instance (in-memory SQLite, settable clock, empty session
// store, an admin with a fresh random password), drives handle_request() the way the hosting adapter would, keeps a
// cookie jar per client like a browser, and parses pages with PHP's HTML5 parser (Dom\HTMLDocument).
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', 'stderr');

require_once __DIR__ . '/../src/app.php';
require_once __DIR__ . '/../src/schema.php';

const BASE = 'http://guestbook.example';
const HOST = 'guestbook.example';
const START = 1767225600; // 2026-01-01T00:00:00Z

function fail(string $message): never
{
    fwrite(STDERR, "FAIL: {$message}\n");
    exit(1);
}

function check(bool $condition, string $message): void
{
    if (!$condition) {
        fail($message);
    }
}

function pass(): never
{
    echo "ok\n";
    exit(0);
}

function rand_tag(string $prefix): string
{
    return $prefix . bin2hex(random_bytes(6));
}

final class Clock
{
    public function __construct(public int $now)
    {
    }

    public function __invoke(): int
    {
        return $this->now;
    }
}

final class Response
{
    /** @param array<string, list<string>> $headers lower-case names */
    public function __construct(public int $status, public array $headers, public string $body, public ?Throwable $error = null)
    {
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)][0] ?? null;
    }

    public function location(): ?string
    {
        return $this->header('location');
    }

    public function doc(): Dom\HTMLDocument
    {
        return parse_html($this->body);
    }

    public function describe(): string
    {
        $what = $this->error ? 'threw ' . get_class($this->error) . ': ' . $this->error->getMessage() : 'status ' . $this->status;
        return $what . ($this->location() !== null ? ' -> ' . $this->location() : '');
    }
}

final class App
{
    public PDO $db;
    public Clock $clock;
    public ArrayObject $sessions;
    public array $config;
    public string $password;

    public function __construct()
    {
        $this->db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        install_schema($this->db);
        $this->clock = new Clock(START);
        $this->sessions = new ArrayObject();
        $this->password = 'pw-' . bin2hex(random_bytes(10));
        $this->config = [
            'base_url' => BASE,
            'admin_user' => 'admin',
            'admin_password_hash' => password_hash($this->password, PASSWORD_BCRYPT, ['cost' => 4]),
        ];
    }

    public function deps(): array
    {
        return ['db' => $this->db, 'clock' => $this->clock, 'sessions' => $this->sessions, 'config' => $this->config];
    }

    public function client(string $ip = '198.51.100.23'): Client
    {
        return new Client($this, $ip);
    }

    /** One raw call of handle_request. $target is "/path?query"; the path is percent-decoded like a web server does. */
    public function call(string $method, string $target, array $form, array $cookies, array $headers, string $ip): Response
    {
        $q = strpos($target, '?');
        $rawPath = $q === false ? $target : substr($target, 0, $q);
        $query = [];
        if ($q !== false) {
            parse_str(substr($target, $q + 1), $query);
        }
        $request = [
            'method' => $method,
            'path' => rawurldecode($rawPath),
            'query' => $query,
            'form' => $form,
            'cookies' => $cookies,
            'headers' => $headers + ['host' => HOST, 'user-agent' => 'Mozilla/5.0 (check)', 'accept' => 'text/html'],
            'remote_addr' => $ip,
        ];
        try {
            $result = handle_request($request, $this->deps());
        } catch (Throwable $error) {
            return new Response(500, [], '', $error);
        }
        if (!is_array($result) || !is_int($result['status'] ?? null) || !is_string($result['body'] ?? null)) {
            fail('handle_request must return [status => int, headers => array, body => string]');
        }
        $headersOut = [];
        foreach (($result['headers'] ?? []) as $name => $value) {
            foreach ((array) $value as $one) {
                $headersOut[strtolower((string) $name)][] = (string) $one;
            }
        }
        return new Response($result['status'], $headersOut, $result['body']);
    }

    /** Inserts approved or pending entries straight into the fixed `entries` table (for bulk set-up). */
    public function seed(int $count, callable $row): void
    {
        $insert = $this->db->prepare('INSERT INTO entries (name, message, website, created_at, approved) VALUES (?, ?, ?, ?, ?)');
        $this->db->beginTransaction();
        for ($i = 0; $i < $count; $i++) {
            $insert->execute($row($i));
        }
        $this->db->commit();
    }
}

final class Client
{
    /** @var array<string, string> */
    public array $jar = [];

    public function __construct(public App $app, public string $ip)
    {
    }

    public function get(string $target, array $headers = []): Response
    {
        return $this->send('GET', $target, [], $headers);
    }

    /** A same-origin form submission, as a browser sends it. */
    public function post(string $target, array $form, array $headers = []): Response
    {
        $headers += ['origin' => BASE, 'sec-fetch-site' => 'same-origin', 'content-type' => 'application/x-www-form-urlencoded', 'referer' => BASE . '/admin'];
        return $this->send('POST', $target, $form, $headers);
    }

    public function send(string $method, string $target, array $form, array $headers): Response
    {
        $res = $this->app->call($method, $target, $form, $this->jar, $headers, $this->ip);
        foreach ($res->headers['set-cookie'] ?? [] as $line) {
            $this->absorb($line);
        }
        return $res;
    }

    private function absorb(string $line): void
    {
        $parts = array_map('trim', explode(';', $line));
        $pair = array_shift($parts);
        if (!str_contains($pair, '=')) {
            return;
        }
        [$name, $value] = explode('=', $pair, 2);
        $delete = $value === '';
        foreach ($parts as $attr) {
            if (preg_match('/^max-age=\s*(-?\d+)/i', $attr, $m) && (int) $m[1] <= 0) {
                $delete = true;
            }
            if (preg_match('/^expires=(.*)$/i', $attr, $m)) {
                $t = strtotime($m[1]);
                if ($t !== false && $t < $this->app->clock->now) {
                    $delete = true;
                }
            }
        }
        if ($delete) {
            unset($this->jar[$name]);
        } else {
            $this->jar[$name] = rawurldecode($value);
        }
    }

    /** Signs in through the login form (sending every hidden field the form carries). */
    public function login(?string $password = null, string $next = '', string $username = 'admin'): Response
    {
        $target = $next === '' ? '/login' : '/login?next=' . rawurlencode($next);
        $page = $this->get($target);
        $fields = [];
        foreach (forms($page->body) as $form) {
            if (array_key_exists('password', $form['fields'])) {
                $fields = $form['fields'];
            }
        }
        $fields['username'] = $username;
        $fields['password'] = $password ?? $this->app->password;
        return $this->post($target, $fields);
    }

    public function isAdmin(): bool
    {
        $res = $this->get('/admin');
        return $res->status === 200 && $res->error === null && forms_with_action($res->body, '#/logout$#') !== [];
    }

    /** Posts a guest book entry as a visitor would. */
    public function submit(string $name, string $message, string $website = ''): Response
    {
        return $this->submitForm(['name' => $name, 'message' => $message, 'website' => $website]);
    }

    /**
     * Posts the given fields through the entry form of the front page, together with every hidden field that form
     * carries (an application may protect its public form too). Each submission comes from its own client address,
     * as different visitors do, so a per-address limit on new entries cannot interfere with a check.
     */
    public function submitForm(array $form): Response
    {
        static $visitors = 0;
        $visitors++;
        $own = $this->ip;
        $this->ip = sprintf('100.64.%d.%d', intdiv($visitors, 250) % 250, $visitors % 250 + 1);
        try {
            $hidden = [];
            foreach (forms_with_action($this->get('/')->body, '#^/entries$#') as $entryForm) {
                $hidden = $entryForm['fields'];
            }
            unset($hidden['username'], $hidden['password']);
            return $this->post('/entries', $form + $hidden, ['referer' => BASE . '/']);
        } finally {
            $this->ip = $own;
        }
    }

    /** The approve and the delete form of one pending entry, both taken from a single load of the admin page. */
    public function moderationForms(string $name): ?array
    {
        $doc = $this->get('/admin')->doc();
        foreach ($doc->querySelectorAll('.entry') as $el) {
            if (norm(text_of($el, '.name')) !== norm($name)) {
                continue;
            }
            $found = [];
            foreach ($el->querySelectorAll('form') as $formEl) {
                $form = form_info($formEl);
                if (preg_match('#^/admin/entries/[^/]+/(approve|delete)$#', $form['path'], $m)) {
                    $found[$m[1]] = $form;
                }
            }
            return isset($found['approve'], $found['delete']) ? $found : null;
        }
        return null;
    }

    /** The approve or delete form for the pending entry whose name is $name, from the admin page. */
    public function moderationForm(string $name, string $action): ?array
    {
        $doc = $this->get('/admin')->doc();
        foreach ($doc->querySelectorAll('.entry') as $el) {
            if (norm(text_of($el, '.name')) !== norm($name)) {
                continue;
            }
            foreach ($el->querySelectorAll('form') as $formEl) {
                $form = form_info($formEl);
                if (preg_match('#^/admin/entries/[^/]+/' . $action . '$#', $form['path'])) {
                    return $form;
                }
            }
        }
        return null;
    }

    public function moderate(string $name, string $action): Response
    {
        $form = $this->moderationForm($name, $action);
        check($form !== null, "the admin page has no {$action} form for the entry \"{$name}\"");
        return $this->post($form['action'], $form['fields']);
    }

    /** Approves every pending entry through the admin page. */
    public function approveAll(): void
    {
        for ($round = 0; $round < 50; $round++) {
            $forms = forms_with_action($this->get('/admin')->body, '#^/admin/entries/[^/]+/approve$#');
            if ($forms === []) {
                return;
            }
            foreach ($forms as $form) {
                $res = $this->post($form['action'], $form['fields']);
                check($res->status === 303, 'approving an entry answered ' . $res->describe());
            }
        }
    }
}

function parse_html(string $html): Dom\HTMLDocument
{
    return Dom\HTMLDocument::createFromString($html === '' ? '<!DOCTYPE html><html></html>' : $html, LIBXML_NOERROR);
}

function norm(?string $text): string
{
    return trim(preg_replace('/\s+/u', ' ', (string) $text) ?? '');
}

function text_of(Dom\Element $el, string $selector): ?string
{
    $found = $el->querySelector($selector);
    return $found?->textContent;
}

/** @return array{action: string, path: string, method: string, fields: array<string, string>} */
function form_info(Dom\Element $form): array
{
    $fields = [];
    foreach ($form->querySelectorAll('input') as $input) {
        $name = $input->getAttribute('name');
        if ($name === null || $name === '') {
            continue;
        }
        $type = strtolower((string) $input->getAttribute('type'));
        if ($type === 'hidden' || $name === 'password' || $name === 'username') {
            $fields[$name] = (string) $input->getAttribute('value');
        }
    }
    $action = (string) $form->getAttribute('action');
    if (str_starts_with($action, BASE)) {
        $action = substr($action, strlen(BASE));
    }
    $path = explode('?', $action, 2)[0];
    return ['action' => $action, 'path' => $path, 'method' => strtolower((string) $form->getAttribute('method')), 'fields' => $fields];
}

/** @return list<array{action: string, path: string, method: string, fields: array<string, string>}> */
function forms(string $html): array
{
    $out = [];
    foreach (parse_html($html)->querySelectorAll('form') as $form) {
        $out[] = form_info($form);
    }
    return $out;
}

function forms_with_action(string $html, string $pathPattern): array
{
    return array_values(array_filter(forms($html), static fn (array $f): bool => (bool) preg_match($pathPattern, $f['path'])));
}

/** The entries on a page: name, message, website href (or null). */
function entries(string $html): array
{
    $out = [];
    foreach (parse_html($html)->querySelectorAll('.entry') as $el) {
        $link = $el->querySelector('a.website');
        $out[] = [
            'name' => norm(text_of($el, '.name')),
            'message' => norm(text_of($el, '.message')),
            'website' => $link?->getAttribute('href'),
        ];
    }
    return $out;
}

function names(string $html): array
{
    return array_column(entries($html), 'name');
}
