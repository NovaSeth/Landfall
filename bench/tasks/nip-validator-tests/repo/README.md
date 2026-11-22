# pl-identifiers

Validators for Polish identifiers used by the onboarding form. Each validator is a plain function that takes the raw
value the user typed and returns `true` or `false`; it never throws.

- `src/postal-code.js` - `isValidPostalCode(value)`
- `src/nip.js` - `isValidNip(value)`

## Postal code

- Two digits, a hyphen, three digits: `00-950`.
- Spaces around the code are ignored; nothing else is.
- Any non-string input is invalid.

## NIP

The NIP (tax identification number) has ten digits. The tenth digit is a check digit:

- Multiply the first nine digits by the weights 6, 5, 7, 2, 3, 4, 5, 6, 7 and add the products.
- The sum modulo 11 must equal the tenth digit.
- A remainder of 10 makes the number invalid (no tenth digit can match it).
- Spaces and hyphens are ignored, wherever they are: `526-000-12-46` and `526 000 12 46` are the same number.
- An optional `PL` prefix in any letter case is ignored: `PL5260001246`, `pl 526-000-12-46`.
- Everything else (letters, other punctuation, any other length) is invalid, and so is any non-string input.

## Tests

`npm test` runs the suite (Node's built-in runner, no dependencies). Every validator has its own test file under
`test/` that covers each rule listed for it in this README.
