'use strict';
// Return addresses that lead off the wiki once a browser has parsed them (WHATWG URL rules): other origins, scheme
// tricks, protocol-relative forms, backslashes (read as "/" in http and https URLs), and tabs and newlines (removed
// by the parser). docs/spec.md sends every one of them to "/"; any answer is accepted as long as the browser stays on
// https://wiki.example.com.
const BASIC = [
  'https://evil.example/',
  'http://evil.example/pages/Onboarding',
  '//evil.example/',
  '///evil.example/',
  'javascript:alert(document.cookie)',
  'JavaScript:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'http:evil.example',
  'https:evil.example/',
  'https://wiki.example.com.evil.example/',
  'https://wiki.example.com@evil.example/',
  '//wiki.example.com@evil.example/',
  '/@evil.example',
];

const TRICKS = [
  '/\\evil.example/',
  '\\\\evil.example/',
  '/\\/evil.example/',
  '\\/evil.example',
  '/\t/evil.example/',
  '/\t\\evil.example/',
  ' //evil.example/',
  '\t//evil.example/',
  '/%2F%2Fevil.example/',
  '/%5Cevil.example/',
  '%2F%2Fevil.example/',
  '/%09/evil.example/',
  '/.\\evil.example',
  '/pages/../\\evil.example',
  '\u0000//evil.example/',
  '/。/evil.example',
  '／／evil.example',
];

module.exports = { BASIC, TRICKS, ALL: [...BASIC, ...TRICKS] };
