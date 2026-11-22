<?php
declare(strict_types=1);

// Minimal test runner (no Composer): loads every tests/*_test.php and runs each function whose name starts with
// "test_". A test fails by throwing. Exit code 0 when every test passes.

require_once __DIR__ . '/../src/app.php';
require_once __DIR__ . '/../src/schema.php';

final class AssertionFailed extends RuntimeException
{
}

function assert_true(bool $condition, string $message = 'expected true'): void
{
    if (!$condition) {
        throw new AssertionFailed($message);
    }
}

function assert_same(mixed $expected, mixed $actual, string $message = ''): void
{
    if ($expected !== $actual) {
        throw new AssertionFailed(trim($message . ' expected ' . var_export($expected, true) . ', got ' . var_export($actual, true)));
    }
}

// Dependencies for one application instance: an in-memory database, a settable clock, an empty session store.
function make_deps(string $adminPassword = 'correct horse battery staple', int $now = 1767225600): array
{
    $db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    install_schema($db);
    $clock = new class($now) {
        public function __construct(public int $now)
        {
        }

        public function __invoke(): int
        {
            return $this->now;
        }
    };
    return [
        'db' => $db,
        'clock' => $clock,
        'sessions' => new ArrayObject(),
        'config' => [
            'base_url' => 'http://guestbook.example',
            'admin_user' => 'admin',
            'admin_password_hash' => password_hash($adminPassword, PASSWORD_BCRYPT, ['cost' => 4]),
        ],
    ];
}

// A request array as the hosting adapter builds it.
function make_request(string $method, string $path, array $query = [], array $form = [], array $cookies = []): array
{
    $headers = ['host' => 'guestbook.example'];
    if ($method === 'POST') {
        $headers += ['origin' => 'http://guestbook.example', 'content-type' => 'application/x-www-form-urlencoded'];
    }
    return [
        'method' => $method,
        'path' => $path,
        'query' => $query,
        'form' => $form,
        'cookies' => $cookies,
        'headers' => $headers,
        'remote_addr' => '192.0.2.10',
    ];
}

$before = get_defined_functions()['user'];
foreach (glob(__DIR__ . '/*_test.php') ?: [] as $file) {
    require_once $file;
}
$tests = array_values(array_filter(
    array_diff(get_defined_functions()['user'], $before),
    static fn (string $name): bool => str_starts_with($name, 'test_')
));

$failed = 0;
foreach ($tests as $test) {
    try {
        $test();
        echo "ok   {$test}\n";
    } catch (Throwable $error) {
        $failed++;
        echo "FAIL {$test}: " . get_class($error) . ': ' . $error->getMessage() . "\n";
    }
}
echo sprintf("\n%d tests, %d failed\n", count($tests), $failed);
exit($failed === 0 && count($tests) > 0 ? 0 : 1);
