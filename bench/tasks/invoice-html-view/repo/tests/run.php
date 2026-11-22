<?php
declare(strict_types=1);

// Minimal test runner: `php tests/run.php` loads every tests/*_test.php file and runs the tests they register.
// A test is test('name', function () { ... }); a failed assertion throws. The exit code is 1 when any test failed.

require_once __DIR__ . '/../src/render.php';

$GLOBALS['tests'] = [];

function test(string $name, callable $body): void
{
    $GLOBALS['tests'][] = [$name, $body];
}

function assert_same(mixed $expected, mixed $actual, string $message = ''): void
{
    if ($expected !== $actual) {
        throw new RuntimeException(trim($message . ' expected ' . var_export($expected, true) . ', got ' . var_export($actual, true)));
    }
}

function assert_contains(string $needle, string $haystack, string $message = ''): void
{
    if (!str_contains($haystack, $needle)) {
        throw new RuntimeException(trim($message . ' missing ' . var_export($needle, true) . ' in ' . var_export($haystack, true)));
    }
}

function assert_not_contains(string $needle, string $haystack, string $message = ''): void
{
    if (str_contains($haystack, $needle)) {
        throw new RuntimeException(trim($message . ' unexpected ' . var_export($needle, true) . ' in ' . var_export($haystack, true)));
    }
}

foreach (glob(__DIR__ . '/*_test.php') as $file) {
    require $file;
}

$failed = 0;
foreach ($GLOBALS['tests'] as [$name, $body]) {
    try {
        $body();
        echo "ok   $name\n";
    } catch (Throwable $error) {
        $failed++;
        echo "FAIL $name: {$error->getMessage()}\n";
    }
}
echo (count($GLOBALS['tests']) - $failed) . '/' . count($GLOBALS['tests']) . " passed\n";
exit($failed ? 1 : 0);
