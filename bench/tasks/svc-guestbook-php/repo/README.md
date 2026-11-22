# guestbook

The guest book of our holiday cottage site: visitors leave entries, the owner approves them in a small admin area,
and approved entries are public and searchable. Plain PHP 8.4, no framework, no Composer; SQLite through PDO.

- `docs/spec.md` - what the application does: the interface, the pages and every route.
- `src/app.php` - `handle_request(array $request, array $deps): array`, the whole application. The hosting adapter
  (kept in the infrastructure repository) builds `$request` from the HTTP request and writes the response out.
- `src/schema.php` - `install_schema(PDO $db)`, the database tables.
- `src/html.php` - `render_page()`, the site layout.
- `tests/` - the tests. Run them with `php tests/run.php`; every `tests/*_test.php` file is loaded and each
  function named `test_*` runs. `make_deps()` and `make_request()` in `tests/run.php` build an application
  instance with an in-memory database.
