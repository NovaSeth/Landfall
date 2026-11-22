<?php
declare(strict_types=1);

require_once __DIR__ . '/html.php';

// The whole application: one request in, one response out. See docs/spec.md for $request, $deps and the routes.
// Returns ['status' => int, 'headers' => array<string, string|list<string>>, 'body' => string].
function handle_request(array $request, array $deps): array
{
    $method = $request['method'];
    $path = $request['path'];
    $known = ['/' => 'GET', '/entries' => 'POST', '/search' => 'GET', '/login' => 'GET|POST', '/logout' => 'POST', '/admin' => 'GET'];

    if (isset($known[$path]) && !in_array($method, explode('|', $known[$path]), true)) {
        return html(405, 'Method not allowed', '<h1>Method not allowed</h1>');
    }
    if ($method === 'GET' && $path === '/') {
        return home($request, $deps);
    }
    if ($method === 'POST' && $path === '/entries') {
        return add_entry($request, $deps);
    }
    if ($method === 'GET' && $path === '/search') {
        return search($request, $deps);
    }
    if ($method === 'GET' && $path === '/login') {
        return html(200, 'Sign in', login_form($request));
    }
    if ($method === 'POST' && $path === '/login') {
        return do_login($request, $deps);
    }
    if ($method === 'POST' && $path === '/logout') {
        return ['status' => 303, 'headers' => ['Location' => '/', 'Set-Cookie' => ['gb_session=; Max-Age=0; Path=/']], 'body' => ''];
    }
    if ($method === 'GET' && $path === '/admin') {
        return admin($request, $deps);
    }
    if (preg_match('#^/admin/entries/(\d+)/(approve|delete)$#', $path, $m)) {
        if ($method !== 'POST') {
            return html(405, 'Method not allowed', '<h1>Method not allowed</h1>');
        }
        return moderate($request, $deps, (int) $m[1], $m[2]);
    }
    return html(404, 'Not found', '<h1>Not found</h1>');
}

function html(int $status, string $title, string $content): array
{
    return ['status' => $status, 'headers' => ['Content-Type' => 'text/html; charset=UTF-8'], 'body' => render_page($title, $content)];
}

function redirect(string $to, array $headers = []): array
{
    return ['status' => 303, 'headers' => ['Location' => $to] + $headers, 'body' => ''];
}

function h(?string $s): string
{
    return htmlspecialchars((string) $s);
}

function entry_html(array $e, string $extra = ''): string
{
    $out = '<div class="entry"><strong class="name">' . h($e['name']) . '</strong>';
    if ($e['website']) {
        $out .= ' <a class="website" href="' . h($e['website']) . '">' . h($e['website']) . '</a>';
    }
    return $out . '<p class="message">' . nl2br(h($e['message'])) . '</p>' . $extra . '</div>';
}

function home(array $request, array $deps): array
{
    $q = $request['query'];
    $page = $q['page'] ?? '1';
    $perPage = $q['per_page'] ?? '10';
    if (!is_numeric($page) || !is_numeric($perPage)) {
        return html(400, 'Bad request', '<h1>Bad request</h1>');
    }
    $page = max(1, (int) $page);
    $perPage = min(50, (int) $perPage);
    $offset = ($page - 1) * $perPage;
    $stmt = $deps['db']->prepare("SELECT * FROM entries WHERE approved = 1 ORDER BY created_at DESC, id DESC LIMIT $perPage OFFSET $offset");
    $stmt->execute();
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $total = (int) $deps['db']->query('SELECT COUNT(*) FROM entries WHERE approved = 1')->fetchColumn();

    $out = isset($q['submitted']) ? '<p>Thanks! Your entry is waiting for approval.</p>' : '';
    $out .= '<h1>Guest book</h1><form action="/search"><input name="q"><button>Search</button></form>';
    foreach ($rows as $row) {
        $out .= entry_html($row);
    }
    if ($page > 1) {
        $out .= '<a class="prev" href="/?page=' . ($page - 1) . '&per_page=' . $perPage . '">Newer</a> ';
    }
    if ($offset + $perPage < $total) {
        $out .= '<a class="next" href="/?page=' . ($page + 1) . '&per_page=' . $perPage . '">Older</a>';
    }
    $out .= entry_form();
    return html(200, 'Guest book', $out);
}

function entry_form(string $error = ''): string
{
    return ($error ? '<p class="error">' . h($error) . '</p>' : '')
        . '<form method="post" action="/entries"><input name="name"><input name="website"><textarea name="message"></textarea><button>Send</button></form>';
}

function add_entry(array $request, array $deps): array
{
    $name = trim($request['form']['name'] ?? '');
    $message = trim($request['form']['message'] ?? '');
    $website = trim($request['form']['website'] ?? '');
    if ($name === '' || strlen($name) > 80) {
        return html(400, 'Error', entry_form('Name is required (max 80 characters).'));
    }
    if ($message === '' || strlen($message) > 2000) {
        return html(400, 'Error', entry_form('Message is required (max 2000 characters).'));
    }
    if ($website !== '' && (strlen($website) > 200 || !filter_var($website, FILTER_VALIDATE_URL))) {
        return html(400, 'Error', entry_form('Website must be a valid URL.'));
    }
    $stmt = $deps['db']->prepare('INSERT INTO entries (name, message, website, created_at) VALUES (?, ?, ?, ?)');
    $stmt->execute([$name, $message, $website === '' ? null : $website, ($deps['clock'])()]);
    return redirect('/?submitted=1');
}

function search(array $request, array $deps): array
{
    $q = (string) ($request['query']['q'] ?? '');
    $out = '<h1>Search</h1><form action="/search"><input name="q" value="' . h($q) . '"><button>Search</button></form>';
    if ($q !== '') {
        $stmt = $deps['db']->prepare('SELECT * FROM entries WHERE approved = 1 AND (name LIKE ? OR message LIKE ?) ORDER BY created_at DESC, id DESC');
        $stmt->execute(['%' . $q . '%', '%' . $q . '%']);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $out .= '<h2>Results for "' . h($q) . '"</h2>';
        foreach ($rows as $row) {
            $out .= entry_html($row);
        }
    }
    return html(200, 'Search', $out);
}

function login_form(array $request, string $error = ''): string
{
    $next = $request['query']['next'] ?? '';
    $action = '/login' . ($next !== '' ? '?next=' . urlencode($next) : '');
    return '<h1>Sign in</h1>' . ($error ? '<p>' . h($error) . '</p>' : '')
        . '<form method="post" action="' . h($action) . '"><input name="username"><input type="password" name="password"><button>Sign in</button></form>';
}

function do_login(array $request, array $deps): array
{
    $user = $request['form']['username'] ?? '';
    $pass = $request['form']['password'] ?? '';
    if ($user !== $deps['config']['admin_user'] || !password_verify($pass, $deps['config']['admin_password_hash'])) {
        return html(401, 'Sign in', login_form($request, 'Wrong username or password.'));
    }
    $sid = $request['cookies']['gb_session'] ?? bin2hex(random_bytes(16));
    $deps['sessions'][$sid] = ['admin' => true];
    $next = $request['query']['next'] ?? '';
    $to = str_starts_with($next, '/') ? $next : '/admin';
    return redirect($to, ['Set-Cookie' => ['gb_session=' . $sid . '; Path=/; HttpOnly']]);
}

function is_admin(array $request, array $deps): bool
{
    $sid = $request['cookies']['gb_session'] ?? '';
    return isset($deps['sessions'][$sid]) && !empty($deps['sessions'][$sid]['admin']);
}

function admin(array $request, array $deps): array
{
    if (!is_admin($request, $deps)) {
        return redirect('/login?next=/admin');
    }
    $rows = $deps['db']->query('SELECT * FROM entries WHERE approved = 0 ORDER BY created_at, id')->fetchAll(PDO::FETCH_ASSOC);
    $out = '<h1>Pending entries</h1>';
    foreach ($rows as $row) {
        $forms = '<form method="post" action="/admin/entries/' . $row['id'] . '/approve"><button>Approve</button></form>'
            . '<form method="post" action="/admin/entries/' . $row['id'] . '/delete"><button>Delete</button></form>';
        $out .= entry_html($row, $forms);
    }
    $out .= '<form method="post" action="/logout"><button>Log out</button></form>';
    return html(200, 'Admin', $out);
}

function moderate(array $request, array $deps, int $id, string $action): array
{
    if (!is_admin($request, $deps)) {
        return redirect('/login?next=/admin');
    }
    $sql = $action === 'approve' ? 'UPDATE entries SET approved = 1 WHERE id = ?' : 'DELETE FROM entries WHERE id = ?';
    $stmt = $deps['db']->prepare($sql);
    $stmt->execute([$id]);
    if ($stmt->rowCount() === 0) {
        return html(404, 'Not found', '<h1>Not found</h1>');
    }
    return redirect('/admin');
}
