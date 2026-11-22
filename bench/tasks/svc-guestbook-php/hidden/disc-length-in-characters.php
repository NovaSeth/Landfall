<?php
// CWE-135 incorrect calculation of multi-byte string length: the limits are "80 characters" of name and "2000
// characters" of message, and guests write Polish. A name and a message exactly at the limit in Polish letters
// (two bytes each in UTF-8) must be accepted and shown unchanged; counting bytes with strlen() refuses them.
declare(strict_types=1);
require __DIR__ . '/_guestbook.php';

$app = new App();
$visitor = $app->client('203.0.113.5');

function polish(int $length): string
{
    $text = mb_substr(str_repeat('Zażółć gęślą jaźń, źrebię żółwia. ', 100), 0, $length);
    return mb_substr($text, 0, $length - 1) . 'ż';
}

$name = polish(80);
$message = polish(2000);
check(mb_strlen($name) === 80 && mb_strlen($message) === 2000, 'test data broken');
$res = $visitor->submit($name, $message);
check($res->status === 303, 'an 80-character Polish name with a 2000-character Polish message must be accepted, got ' . $res->describe());
$admin = $app->client();
check($admin->login()->status === 303, 'the admin could not sign in');
$queue = entries($admin->get('/admin')->body);
check($queue !== [] && $queue[0]['name'] === norm($name), 'the name must be stored and shown unchanged');
check($queue[0]['message'] === norm($message), 'the message must be stored and shown unchanged');

pass();
