# tally

Command-line tool that counts how often each distinct line occurs in its input.

```
$ printf 'b\na\nb\n' | node src/cli.js
2	b
1	a
```

Lines are printed with their count, most frequent first; ties keep the order in which the lines first appeared.
Input is read line by line as it is received, so memory use grows with the number of distinct lines, not with the size of the input.
When no input has been received by the time standard input closes, `tally` prints nothing and exits with status 0.

## Options

Both options can be combined.

- `--top N` prints only the `N` most frequent lines.
- `--ignore-case` counts lines that differ only in letter case together, under the spelling seen first.

## Layout

- `src/cli.js`: `run(argv, { stdin, stdout, stderr })` returns a promise of the exit code; the file is also the executable.
- `src/count.js`: `createCounter({ ignoreCase })` with `add(line)` and `entries()`.

## Tests

`npm test` runs the tests (Node's built-in runner, no dependencies).
