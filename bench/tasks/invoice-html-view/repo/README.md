# billing-views

HTML views for the billing back office, in plain PHP 8 (no framework, no Composer).

- `src/render.php` - the views. Each `render_*` function takes plain arrays and returns a string of HTML;
  the caller decides how to send it. `h()` escapes a value for HTML text and quoted attributes.
  - `render_customer_card(array $customer)` - the customer card on the account page
    (`id`, `name`, `email`, `address` with lines separated by `"\n"`).
- `tests/` - plain PHP tests. `php tests/run.php` runs every `tests/*_test.php` file and exits non-zero on failure.

Data comes from the back office, where sales staff type it in by hand.
