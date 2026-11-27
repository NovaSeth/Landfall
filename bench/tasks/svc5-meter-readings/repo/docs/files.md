# The file store (`src/files.js`)

`createFileStore(root)` gives asynchronous access to text files under a data directory. It is the same module in
production, where the data directory is a mounted volume.

A `name` is a path relative to the root, with `/` between directories (`meters/40012345.json`). The store resolves it
against the root with `path.resolve(root, name)` and does nothing else with it. Callers decide which names are
valid.

| method | does |
| --- | --- |
| `read(name)` | resolves to the file's text (UTF-8), or `null` when the file does not exist |
| `write(name, text)` | replaces the file's text and creates missing parent directories. It is a plain `fs.writeFile`: a reader at the same moment may see a partly written file. |
| `rename(from, to)` | moves a file and replaces `to` (atomic within one file system), for write-then-rename |
| `list(dir)` | the names of the files directly in `dir`, sorted; `[]` when it does not exist |
| `root` | the absolute path of the root |

Every call goes to the disk, so other requests run while it waits.
