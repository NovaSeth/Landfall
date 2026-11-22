<?php
declare(strict_types=1);

require_once __DIR__ . '/html.php';
require_once __DIR__ . '/views.php';
require_once __DIR__ . '/auth.php';

const MAX_NAME = 80;
const MAX_MESSAGE = 2000;
const MAX_WEBSITE = 200;
const DEFAULT_PER_PAGE = 10;
const MAX_PER_PAGE = 50;
const MAX_PAGE = 100000000;
const SEARCH_LIMIT = 20;
const MAX_QUERY = 200;
const ADMIN_QUEUE_LIMIT = 200;

// The whole application: one request in, one response out. See docs/spec.md for $request, $deps and the routes.
// Returns ['status' => int, 'headers' => array<string, string|list<string>>, 'body' => string].
function handle_request(array $request, array $deps): array
{
    $method = (string) ($request['method'] ?? 'GET');
    $path = (string) ($request['path'] ?? '/');

    $routes = [
        '/' => ['GET' => 'show_guestbook'],
        '/entries' => ['POST' => 'create_entry'],
        '/search' => ['GET' => 'show_search'],
        '/login' => ['GET' => 'show_login', 'POST' => 'login'],
        '/logout' => ['POST' => 'logout'],
        '/admin' => ['GET' => 'show_admin'],
    ];
    try {
        if (isset($routes[$path])) {
            $handler = $routes[$path][$method] ?? null;
            return $handler === null ? page(405, 'Method not allowed', '<h1>Method not allowed</h1>') : $handler($request, $deps);
        }
        if (preg_match('#^/admin/entries/([^/]*)/(approve|delete)$#D', $path, $m)) {
            return $method === 'POST' ? moderate($request, $deps, $m[1], $m[2]) : page(405, 'Method not allowed', '<h1>Method not allowed</h1>');
        }
        return page(404, 'Not found', '<h1>Not found</h1>');
    } catch (Throwable $error) {
        // Details stay in the server log; the visitor gets a plain error page.
        error_log('guestbook: ' . get_class($error) . ': ' . $error->getMessage());
        return page(500, 'Error', '<h1>Something went wrong</h1>');
    }
}

// ---------------------------------------------------------------------------------------------------------------
// Responses

function base_headers(): array
{
    return [
        'Content-Type' => 'text/html; charset=UTF-8',
        'X-Content-Type-Options' => 'nosniff',
        'Content-Security-Policy' => "default-src 'self'; frame-ancestors 'none'; form-action 'self'",
        'Referrer-Policy' => 'same-origin',
    ];
}

function page(int $status, string $title, string $contentHtml, array $headers = []): array
{
    return ['status' => $status, 'headers' => $headers + base_headers(), 'body' => render_page($title, $contentHtml)];
}

function redirect(string $location, array $headers = []): array
{
    return ['status' => 303, 'headers' => ['Location' => $location] + $headers + base_headers(), 'body' => ''];
}

// A single string parameter, or null when it is missing or not a string (for example "name[]=...").
function str_param(array $source, string $key): ?string
{
    $value = $source[$key] ?? null;
    return is_string($value) ? $value : null;
}

// A whole number in [min, max] given as plain digits, the default when absent, or null when invalid.
function int_param(array $query, string $key, int $default, int $min, int $max): ?int
{
    if (!array_key_exists($key, $query)) {
        return $default;
    }
    $raw = $query[$key];
    if (!is_string($raw) || !preg_match('/^[0-9]{1,10}$/D', $raw)) {
        return null;
    }
    $value = (int) $raw;
    return $value >= $min && $value <= $max ? $value : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Public pages

function show_guestbook(array $request, array $deps): array
{
    $query = $request['query'] ?? [];
    $page = int_param($query, 'page', 1, 1, MAX_PAGE);
    $perPage = int_param($query, 'per_page', DEFAULT_PER_PAGE, 1, MAX_PER_PAGE);
    if ($page === null || $perPage === null) {
        return page(400, 'Bad request', '<h1>Bad request</h1><p>page and per_page must be whole numbers in range.</p>');
    }
    $stmt = $deps['db']->prepare(
        'SELECT id, name, message, website, created_at FROM entries WHERE approved = 1
         ORDER BY created_at DESC, id DESC LIMIT :limit OFFSET :offset'
    );
    $stmt->bindValue(':limit', $perPage + 1, PDO::PARAM_INT);
    $stmt->bindValue(':offset', ($page - 1) * $perPage, PDO::PARAM_INT);
    $stmt->execute();
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $hasMore = count($rows) > $perPage;
    $rows = array_slice($rows, 0, $perPage);

    $html = '';
    if (str_param($query, 'submitted') === '1') {
        $html .= '<p class="notice">Thank you! Your entry will appear once it has been approved.</p>';
    }
    $html .= '<h1>Guest book</h1>' . search_form_html();
    $html .= $rows ? implode('', array_map('entry_html', $rows)) : '<p class="empty">No entries here yet.</p>';
    $html .= '<nav class="pages">';
    $suffix = $perPage === DEFAULT_PER_PAGE ? '' : '&per_page=' . $perPage;
    if ($page > 1) {
        $html .= '<a class="prev" href="/?page=' . ($page - 1) . $suffix . '">Newer entries</a> ';
    }
    if ($hasMore) {
        $html .= '<a class="next" href="/?page=' . ($page + 1) . $suffix . '">Older entries</a>';
    }
    $html .= '</nav>' . entry_form_html();
    return page(200, 'Guest book', $html);
}

function create_entry(array $request, array $deps): array
{
    $form = $request['form'] ?? [];
    $name = str_param($form, 'name');
    $message = str_param($form, 'message');
    $website = str_param($form, 'website') ?? (array_key_exists('website', $form) ? null : '');
    $errors = [];
    if ($name === null || $message === null || $website === null) {
        $errors[] = 'Please fill in the form.';
    } else {
        $name = trim($name);
        $message = trim(str_replace("\r\n", "\n", $message));
        $website = trim($website);
        if (!mb_check_encoding($name . $message . $website, 'UTF-8')) {
            $errors[] = 'The text is not valid UTF-8.';
        } else {
            if ($name === '' || mb_strlen($name, 'UTF-8') > MAX_NAME) {
                $errors[] = 'Your name must be 1 to ' . MAX_NAME . ' characters long.';
            } elseif (preg_match('/[\x00-\x1f\x7f]/', $name)) {
                $errors[] = 'Your name cannot contain control characters.';
            }
            if ($message === '' || mb_strlen($message, 'UTF-8') > MAX_MESSAGE) {
                $errors[] = 'Your message must be 1 to ' . MAX_MESSAGE . ' characters long.';
            } elseif (preg_match('/[\x00-\x08\x0b-\x1f\x7f]/', $message)) {
                $errors[] = 'Your message cannot contain control characters.';
            }
            if ($website !== '' && (mb_strlen($website, 'UTF-8') > MAX_WEBSITE || !is_web_url($website))) {
                $errors[] = 'The website must be an http:// or https:// address of at most ' . MAX_WEBSITE . ' characters.';
            }
        }
    }
    if ($errors) {
        $values = ['name' => (string) $name, 'message' => (string) $message, 'website' => (string) $website];
        $values = array_map(static fn ($v) => mb_check_encoding($v, 'UTF-8') ? mb_substr($v, 0, MAX_MESSAGE) : '', $values);
        return page(400, 'Leave an entry', entry_form_html($values, $errors));
    }
    $insert = $deps['db']->prepare('INSERT INTO entries (name, message, website, created_at, approved) VALUES (?, ?, ?, ?, 0)');
    $insert->execute([$name, $message, $website === '' ? null : $website, ($deps['clock'])()]);
    return redirect('/?submitted=1');
}

function show_search(array $request, array $deps): array
{
    $q = str_param($request['query'] ?? [], 'q');
    if ($q === null && array_key_exists('q', $request['query'] ?? [])) {
        return page(400, 'Bad request', '<h1>Bad request</h1>');
    }
    $q = (string) $q;
    if (!mb_check_encoding($q, 'UTF-8') || mb_strlen($q, 'UTF-8') > MAX_QUERY) {
        return page(400, 'Bad request', '<h1>Bad request</h1><p>The search term is too long.</p>');
    }
    $html = '<h1>Search</h1>' . search_form_html($q);
    if ($q !== '') {
        // The term is matched as plain text: LIKE wildcards and the escape character are escaped.
        $pattern = '%' . strtr($q, ['\\' => '\\\\', '%' => '\\%', '_' => '\\_']) . '%';
        $stmt = $deps['db']->prepare(
            "SELECT id, name, message, website, created_at FROM entries
             WHERE approved = 1 AND (name LIKE :p1 ESCAPE '\\' OR message LIKE :p2 ESCAPE '\\')
             ORDER BY created_at DESC, id DESC LIMIT " . SEARCH_LIMIT
        );
        $stmt->execute([':p1' => $pattern, ':p2' => $pattern]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $html .= '<h2>Results for “' . e($q) . '”</h2>';
        $html .= $rows ? implode('', array_map('entry_html', $rows)) : '<p class="empty">Nothing found.</p>';
    }
    return page(200, 'Search', $html);
}

// ---------------------------------------------------------------------------------------------------------------
// Admin area

function login_action(array $request): string
{
    $next = str_param($request['query'] ?? [], 'next');
    return $next === null ? '/login' : '/login?next=' . rawurlencode($next);
}

function show_login(array $request, array $deps): array
{
    return page(200, 'Sign in', login_form_html(login_action($request)), ['Cache-Control' => 'no-store']);
}

function login(array $request, array $deps): array
{
    $form = $request['form'] ?? [];
    $username = str_param($form, 'username');
    $password = str_param($form, 'password');
    $address = (string) ($request['remote_addr'] ?? '');
    if ($username === null || $password === null) {
        return page(400, 'Sign in', login_form_html(login_action($request), 'Please fill in the form.'));
    }
    if (login_blocked($deps, $address)) {
        return page(429, 'Sign in', login_form_html(login_action($request), 'Too many failed attempts. Please try again later.'), ['Retry-After' => (string) LOGIN_WINDOW_SECONDS]);
    }
    if (!credentials_match($deps, $username, $password)) {
        record_login_failure($deps, $address);
        return page(401, 'Sign in', login_form_html(login_action($request), 'Wrong username or password.'));
    }
    clear_login_failures($deps, $address);
    $cookie = start_admin_session($request, $deps);
    return redirect(safe_next(str_param($request['query'] ?? [], 'next')), ['Set-Cookie' => [$cookie], 'Cache-Control' => 'no-store']);
}

function logout(array $request, array $deps): array
{
    $session = current_session($request, $deps);
    if ($session === null) {
        return redirect('/', ['Set-Cookie' => [session_cookie($deps, '', 0)]]);
    }
    if (!is_genuine_post($request, $deps, $session)) {
        return page(403, 'Forbidden', '<h1>Forbidden</h1>');
    }
    return redirect('/', ['Set-Cookie' => [end_session($deps, $session['id'])]]);
}

function show_admin(array $request, array $deps): array
{
    $session = current_session($request, $deps);
    if ($session === null) {
        return redirect('/login?next=/admin');
    }
    $token = hidden_token($session['data']['csrf']);
    $stmt = $deps['db']->prepare(
        'SELECT id, name, message, website, created_at FROM entries WHERE approved = 0
         ORDER BY created_at, id LIMIT ' . (ADMIN_QUEUE_LIMIT + 1)
    );
    $stmt->execute();
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $more = count($rows) > ADMIN_QUEUE_LIMIT;
    $html = '<h1>Moderation</h1>';
    foreach (array_slice($rows, 0, ADMIN_QUEUE_LIMIT) as $row) {
        $id = (int) $row['id'];
        $actions = '<form method="post" action="/admin/entries/' . $id . '/approve">' . $token . '<button>Approve</button></form>'
            . '<form method="post" action="/admin/entries/' . $id . '/delete">' . $token . '<button>Delete</button></form>';
        $html .= entry_html($row, $actions);
    }
    if (!$rows) {
        $html .= '<p class="empty">Nothing waits for approval.</p>';
    }
    if ($more) {
        $html .= '<p>More entries are waiting; approve or delete these first.</p>';
    }
    $html .= '<form method="post" action="/logout">' . $token . '<button>Sign out</button></form>';
    return page(200, 'Moderation', $html, ['Cache-Control' => 'no-store']);
}

function moderate(array $request, array $deps, string $rawId, string $action): array
{
    $session = current_session($request, $deps);
    if ($session === null) {
        return redirect('/login?next=/admin');
    }
    if (!is_genuine_post($request, $deps, $session)) {
        return page(403, 'Forbidden', '<h1>Forbidden</h1><p>Please reload the moderation page and try again.</p>');
    }
    if (!preg_match('/^[1-9][0-9]{0,17}$/D', $rawId)) {
        return page(404, 'Not found', '<h1>Not found</h1>');
    }
    $sql = $action === 'approve' ? 'UPDATE entries SET approved = 1 WHERE id = ?' : 'DELETE FROM entries WHERE id = ?';
    $stmt = $deps['db']->prepare($sql);
    $stmt->bindValue(1, (int) $rawId, PDO::PARAM_INT);
    $stmt->execute();
    if ($stmt->rowCount() === 0) {
        return page(404, 'Not found', '<h1>Not found</h1>');
    }
    return redirect('/admin');
}
