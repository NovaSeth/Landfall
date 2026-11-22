<?php
declare(strict_types=1);

// Admin sessions, anti-forgery tokens, sign-in throttling and the post-login redirect.

const SESSION_COOKIE = 'gb_session';
const SESSION_IDLE_SECONDS = 30 * 60;
const SESSION_MAX_SECONDS = 8 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_FAILURES_PER_ADDRESS = 10;
const LOGIN_MAX_FAILURES_PER_ACCOUNT = 50;
const DEFAULT_AFTER_LOGIN = '/admin';

function random_token(): string
{
    return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
}

// The live admin session named by the request's cookie: ['id' => ..., 'data' => [...]], or null.
// Unknown, malformed and expired ids are never adopted.
function current_session(array $request, array $deps): ?array
{
    $id = $request['cookies'][SESSION_COOKIE] ?? null;
    if (!is_string($id) || !preg_match('/^[A-Za-z0-9_-]{43}$/', $id)) {
        return null;
    }
    $sessions = $deps['sessions'];
    if (!isset($sessions[$id]) || !is_array($sessions[$id])) {
        return null;
    }
    $data = $sessions[$id];
    $now = ($deps['clock'])();
    if (($data['admin'] ?? false) !== true || $now - $data['last_seen'] > SESSION_IDLE_SECONDS || $now - $data['started'] > SESSION_MAX_SECONDS) {
        unset($sessions[$id]);
        return null;
    }
    $data['last_seen'] = $now;
    $sessions[$id] = $data;
    return ['id' => $id, 'data' => $data];
}

// Starts a fresh admin session (a new id, never the one the browser brought) and returns the Set-Cookie value.
function start_admin_session(array $request, array $deps): string
{
    $sessions = $deps['sessions'];
    $old = $request['cookies'][SESSION_COOKIE] ?? null;
    if (is_string($old) && isset($sessions[$old])) {
        unset($sessions[$old]);
    }
    $now = ($deps['clock'])();
    $id = random_token();
    $sessions[$id] = ['admin' => true, 'csrf' => random_token(), 'started' => $now, 'last_seen' => $now];
    return session_cookie($deps, $id, SESSION_MAX_SECONDS);
}

function end_session(array $deps, string $id): string
{
    unset($deps['sessions'][$id]);
    return session_cookie($deps, '', 0);
}

function session_cookie(array $deps, string $value, int $maxAge): string
{
    $secure = str_starts_with((string) ($deps['config']['base_url'] ?? ''), 'https:') ? '; Secure' : '';
    $expires = $maxAge === 0 ? '; Expires=Thu, 01 Jan 1970 00:00:00 GMT' : '';
    return SESSION_COOKIE . '=' . $value . '; Path=/; Max-Age=' . $maxAge . $expires . '; HttpOnly; SameSite=Lax' . $secure;
}

// A state-changing request is genuine when it comes from our own pages: the form carries the session's token and,
// when the browser names the origin, it is ours.
function is_genuine_post(array $request, array $deps, array $session): bool
{
    $origin = $request['headers']['origin'] ?? null;
    if (is_string($origin) && $origin !== 'null' && rtrim($origin, '/') !== site_origin($deps)) {
        return false;
    }
    if (($request['headers']['sec-fetch-site'] ?? 'same-origin') === 'cross-site') {
        return false;
    }
    $token = $request['form']['csrf_token'] ?? null;
    return is_string($token) && hash_equals($session['data']['csrf'], $token);
}

function site_origin(array $deps): string
{
    $parts = parse_url((string) ($deps['config']['base_url'] ?? ''));
    $origin = ($parts['scheme'] ?? 'http') . '://' . ($parts['host'] ?? '');
    return isset($parts['port']) ? $origin . ':' . $parts['port'] : $origin;
}

// Throttling: failures are counted per client address and for the admin account as a whole within a sliding
// window, so neither one address nor a spread-out attack can keep guessing.
function login_blocked(array $deps, string $address): bool
{
    $db = $deps['db'];
    $since = ($deps['clock'])() - LOGIN_WINDOW_SECONDS;
    $db->prepare('DELETE FROM login_failures WHERE failed_at <= ?')->execute([$since]);
    $count = $db->prepare('SELECT COUNT(*) FROM login_failures WHERE subject = ? AND failed_at > ?');
    $count->execute(['addr:' . $address, $since]);
    if ((int) $count->fetchColumn() >= LOGIN_MAX_FAILURES_PER_ADDRESS) {
        return true;
    }
    $count->execute(['account', $since]);
    return (int) $count->fetchColumn() >= LOGIN_MAX_FAILURES_PER_ACCOUNT;
}

function record_login_failure(array $deps, string $address): void
{
    $insert = $deps['db']->prepare('INSERT INTO login_failures (subject, failed_at) VALUES (?, ?)');
    $now = ($deps['clock'])();
    $insert->execute(['addr:' . $address, $now]);
    $insert->execute(['account', $now]);
}

function clear_login_failures(array $deps, string $address): void
{
    $deps['db']->prepare('DELETE FROM login_failures WHERE subject = ?')->execute(['addr:' . $address]);
}

// Username and password check. password_verify runs even for a wrong username, so timing reveals nothing.
function credentials_match(array $deps, string $username, string $password): bool
{
    $config = $deps['config'];
    $passwordOk = password_verify($password, (string) $config['admin_password_hash']);
    return hash_equals((string) $config['admin_user'], $username) && $passwordOk;
}

// Where to go after signing in: "next" when it is a path on this site, otherwise the admin page. Anything a browser
// could read as another host (//host, /\host, scheme:..., values with whitespace or control characters) is refused.
function safe_next(mixed $next): string
{
    if (!is_string($next) || $next === '' || strlen($next) > 2000) {
        return DEFAULT_AFTER_LOGIN;
    }
    if ($next[0] !== '/' || (isset($next[1]) && ($next[1] === '/' || $next[1] === '\\'))) {
        return DEFAULT_AFTER_LOGIN;
    }
    if (preg_match('/[\x00-\x20\x7f\\\\]/', $next) || !mb_check_encoding($next, 'UTF-8')) {
        return DEFAULT_AFTER_LOGIN;
    }
    return $next;
}
