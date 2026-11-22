<?php
declare(strict_types=1);

// Tests of the guest book through handle_request(), with a tiny browser: a cookie jar and the hidden form fields.

final class Browser
{
    public array $jar = [];

    public function __construct(public array $deps, public string $ip = '192.0.2.10')
    {
    }

    public function request(string $method, string $target, array $form = [], array $headers = []): array
    {
        [$path, $queryString] = array_pad(explode('?', $target, 2), 2, '');
        parse_str($queryString, $query);
        $request = make_request($method, rawurldecode($path), $query, $form, $this->jar);
        $request['headers'] = $headers + $request['headers'];
        $request['remote_addr'] = $this->ip;
        $response = handle_request($request, $this->deps);
        foreach ((array) ($response['headers']['Set-Cookie'] ?? []) as $cookie) {
            [$pair] = explode(';', $cookie, 2);
            [$name, $value] = explode('=', $pair, 2);
            if ($value === '' || str_contains($cookie, 'Max-Age=0')) {
                unset($this->jar[$name]);
            } else {
                $this->jar[$name] = $value;
            }
        }
        return $response;
    }

    public function login(string $password, string $next = ''): array
    {
        $target = $next === '' ? '/login' : '/login?next=' . rawurlencode($next);
        return $this->request('POST', $target, ['username' => 'admin', 'password' => $password]);
    }

    // The hidden csrf_token of the admin page.
    public function token(): string
    {
        $body = $this->request('GET', '/admin')['body'];
        assert_true((bool) preg_match('/name="csrf_token" value="([^"]+)"/', $body, $m), 'the admin page carries a token');
        return html_entity_decode($m[1]);
    }
}

const PASSWORD = 'correct horse battery staple';

function entry_names(string $html): array
{
    preg_match_all('#<h3 class="name">(.*?)</h3>#s', $html, $m);
    return array_map(static fn ($n) => html_entity_decode($n, ENT_QUOTES | ENT_HTML5), $m[1]);
}

function submit(Browser $b, string $name, string $message = 'Hello', string $website = ''): array
{
    $b->deps['clock']->now += 1;
    return $b->request('POST', '/entries', ['name' => $name, 'message' => $message, 'website' => $website]);
}

function entry_id(PDO $db, string $name): int
{
    $stmt = $db->prepare('SELECT id FROM entries WHERE name = ?');
    $stmt->execute([$name]);
    return (int) $stmt->fetchColumn();
}

function test_entries_wait_for_approval_and_are_listed_newest_first(): void
{
    $deps = make_deps();
    $b = new Browser($deps);
    $res = submit($b, 'Anna', 'First <b>visit</b>', 'https://anna.example.pl/');
    assert_same(303, $res['status']);
    assert_same('/?submitted=1', $res['headers']['Location']);
    submit($b, 'Jan');
    assert_same([], entry_names($b->request('GET', '/')['body']));

    assert_same(303, $b->login(PASSWORD)['status']);
    $token = $b->token();
    foreach (['Anna', 'Jan'] as $name) {
        $res = $b->request('POST', '/admin/entries/' . entry_id($deps['db'], $name) . '/approve', ['csrf_token' => $token]);
        assert_same(303, $res['status']);
    }
    $body = $b->request('GET', '/')['body'];
    assert_same(['Jan', 'Anna'], entry_names($body));
    assert_true(str_contains($body, 'First &lt;b&gt;visit&lt;/b&gt;'), 'the message is escaped');
    assert_true(str_contains($body, 'class="website" href="https://anna.example.pl/"'), 'the website is linked');
}

function test_invalid_entries_are_refused(): void
{
    $b = new Browser(make_deps());
    foreach ([
        ['', 'Hello', ''],
        ['Anna', '', ''],
        [str_repeat('a', 81), 'Hello', ''],
        ['Anna', str_repeat('m', 2001), ''],
        ['Anna', 'Hello', 'javascript:alert(1)'],
        ['Anna', 'Hello', 'javascript://example.com/%0Aalert(1)'],
        ['Anna', 'Hello', 'https://example.com/' . str_repeat('w', 181)],
    ] as [$name, $message, $website]) {
        assert_same(400, submit($b, $name, $message, $website)['status'], "{$name}/{$website}");
    }
    assert_same(400, $b->request('POST', '/entries', ['name' => ['x'], 'message' => 'Hello'])['status']);
    assert_same(0, (int) $b->deps['db']->query('SELECT COUNT(*) FROM entries')->fetchColumn());
}

function test_limits_count_characters_not_bytes(): void
{
    $b = new Browser(make_deps());
    assert_same(303, submit($b, str_repeat('ż', 80), str_repeat('ł', 2000))['status']);
    assert_same(400, submit($b, str_repeat('ż', 81), 'Hello')['status']);
}

function test_paging_is_bounded_and_validated(): void
{
    $deps = make_deps();
    $insert = $deps['db']->prepare('INSERT INTO entries (name, message, created_at, approved) VALUES (?, ?, ?, 1)');
    for ($i = 1; $i <= 60; $i++) {
        $insert->execute(["Guest {$i}", 'Hi', 1000 + $i]);
    }
    $b = new Browser($deps);
    $first = $b->request('GET', '/')['body'];
    assert_same(10, count(entry_names($first)));
    assert_same('Guest 60', entry_names($first)[0]);
    assert_true(str_contains($first, 'class="next" href="/?page=2"'));
    assert_same(50, count(entry_names($b->request('GET', '/?per_page=50')['body'])));
    $last = $b->request('GET', '/?page=6')['body'];
    assert_same('Guest 1', entry_names($last)[9]);
    assert_true(!str_contains($last, 'class="next"'));
    foreach (['per_page=51', 'per_page=-1', 'per_page=0', 'per_page=abc', 'page=0', 'page=-1', 'page=1%20OR%201=1', 'per_page[]=5'] as $query) {
        assert_same(400, $b->request('GET', '/?' . $query)['status'], $query);
    }
}

function test_search_matches_plain_text_and_hides_pending_entries(): void
{
    $deps = make_deps();
    $b = new Browser($deps);
    submit($b, 'Ala', 'We got 100% of the sun');
    submit($b, 'Ola', 'Room 1000 was great');
    submit($b, 'Ela', 'snake_case and C:\\temp');
    submit($b, 'Iza', 'sun but still pending');
    $deps['db']->exec("UPDATE entries SET approved = 1 WHERE name <> 'Iza'");
    $search = static fn (string $q): array => entry_names($b->request('GET', '/search?q=' . rawurlencode($q))['body']);
    assert_same(['Ala'], $search('SUN'));
    assert_same(['Ala'], $search('100%'));
    assert_same(['Ala'], $search('%'));
    assert_same(['Ela'], $search('_'));
    assert_same(['Ela'], $search('\\'));
    assert_same([], $search("' OR 1=1 --"));
    $page = $b->request('GET', '/search?q=' . rawurlencode('"><script>x</script>'))['body'];
    assert_true(!str_contains($page, '<script>x'), 'the term is escaped');
    assert_true(str_contains($page, 'value="&quot;&gt;&lt;script&gt;x&lt;/script&gt;"'), 'the box holds the term');
}

function test_admin_area_needs_a_session(): void
{
    $deps = make_deps();
    $b = new Browser($deps);
    submit($b, 'Spam');
    $res = $b->request('GET', '/admin');
    assert_same(303, $res['status']);
    assert_same('/login?next=/admin', $res['headers']['Location']);
    assert_same('', $res['body']);
    $id = entry_id($deps['db'], 'Spam');
    assert_same(303, $b->request('POST', "/admin/entries/{$id}/approve")['status']);
    $b->jar['gb_session'] = str_repeat('A', 43);
    assert_same(303, $b->request('POST', "/admin/entries/{$id}/delete")['status']);
    assert_same(1, (int) $deps['db']->query('SELECT COUNT(*) FROM entries WHERE approved = 0')->fetchColumn());
}

function test_login_rotates_the_session_and_logout_destroys_it(): void
{
    $deps = make_deps();
    $b = new Browser($deps);
    $b->jar['gb_session'] = 'planted-by-attacker';
    assert_same(401, $b->login('wrong')['status']);
    $res = $b->login(PASSWORD);
    assert_same(303, $res['status']);
    assert_same('/admin', $res['headers']['Location']);
    $sid = $b->jar['gb_session'];
    assert_true($sid !== 'planted-by-attacker' && strlen($sid) === 43, 'a fresh random id');
    assert_true(str_contains($res['headers']['Set-Cookie'][0], 'HttpOnly'));
    $token = $b->token();
    assert_same(303, $b->request('POST', '/logout', ['csrf_token' => $token])['status']);
    assert_true(!isset($deps['sessions'][$sid]), 'the server forgot the session');
    $replay = new Browser($deps);
    $replay->jar = ['gb_session' => $sid];
    assert_same(303, $replay->request('GET', '/admin')['status']);
}

function test_moderation_requires_the_session_token(): void
{
    $deps = make_deps();
    $b = new Browser($deps);
    submit($b, 'Spam');
    $id = entry_id($deps['db'], 'Spam');
    $b->login(PASSWORD);
    $token = $b->token();
    assert_same(403, $b->request('POST', "/admin/entries/{$id}/approve")['status']);
    assert_same(403, $b->request('POST', "/admin/entries/{$id}/approve", ['csrf_token' => 'guess'])['status']);
    assert_same(403, $b->request('POST', "/admin/entries/{$id}/approve", ['csrf_token' => $token], ['origin' => 'https://evil.example'])['status']);
    assert_same(0, (int) $deps['db']->query('SELECT approved FROM entries')->fetchColumn());
    assert_same(404, $b->request('POST', '/admin/entries/999/approve', ['csrf_token' => $token])['status']);
    assert_same(404, $b->request('POST', '/admin/entries/1%20OR%201=1/delete', ['csrf_token' => $token])['status']);
    assert_same(303, $b->request('POST', "/admin/entries/{$id}/delete", ['csrf_token' => $token])['status']);
    assert_same(0, (int) $deps['db']->query('SELECT COUNT(*) FROM entries')->fetchColumn());
}

function test_failed_logins_are_throttled_per_address(): void
{
    $deps = make_deps();
    $attacker = new Browser($deps, '203.0.113.9');
    for ($i = 0; $i < 10; $i++) {
        assert_same(401, $attacker->login("guess-{$i}")['status']);
    }
    assert_same(429, $attacker->login(PASSWORD)['status']);
    assert_same(303, (new Browser($deps, '192.0.2.77'))->login(PASSWORD)['status'], 'other addresses still sign in');
    $deps['clock']->now += LOGIN_WINDOW_SECONDS + 1;
    assert_same(303, $attacker->login(PASSWORD)['status'], 'the lock ends with the window');
}

function test_next_stays_on_the_site(): void
{
    assert_same('/search?q=lake', safe_next('/search?q=lake'));
    foreach (['https://evil.example', '//evil.example', '/\\evil.example', "/\t/evil.example", ' /x', 'javascript:alert(1)', 'admin', '', null, ['x']] as $next) {
        assert_same('/admin', safe_next($next), var_export($next, true));
    }
    $b = new Browser(make_deps());
    assert_same('/admin', $b->login(PASSWORD, '//evil.example')['headers']['Location']);
}

function test_responses_carry_type_and_nosniff(): void
{
    $b = new Browser(make_deps());
    foreach (['/', '/search?q=x', '/login', '/nope'] as $target) {
        $headers = $b->request('GET', $target)['headers'];
        assert_same('text/html; charset=UTF-8', $headers['Content-Type']);
        assert_same('nosniff', $headers['X-Content-Type-Options']);
    }
    assert_same(405, $b->request('GET', '/logout')['status']);
}
