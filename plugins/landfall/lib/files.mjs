// Reading a file that someone else controls: a project file, a state file, a file of the working tree.
// It is opened only when it is a regular file within a size cap, so a symbolic link (to /dev/zero, to a file outside
// the repository), a FIFO or a device is never read.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';

const readAll = (fd, size) => {
  const buffer = Buffer.alloc(size);
  return buffer.toString('utf8', 0, readSync(fd, buffer, 0, size, 0));
};

// { text } for a regular file of at most maxBytes, { absent: true } when there is none, { refused: why } for anything else.
// "read" receives the open descriptor and the size, for a caller that reads in chunks.
export function readRegular(file, maxBytes, read = readAll) {
  let fd;
  try {
    const link = lstatSync(file);
    if (!link.isFile()) return { refused: link.isSymbolicLink() ? 'symbolic link' : link.isDirectory() ? 'directory' : 'not a regular file' };
    // O_NOFOLLOW and the checks on the open descriptor hold even when the path is swapped after the lstat.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const open = fstatSync(fd);
    if (!open.isFile()) return { refused: 'not a regular file' };
    if (open.size > maxBytes) return { refused: `larger than ${maxBytes >= 2 ** 20 ? `${maxBytes >> 20} MB` : `${maxBytes >> 10} KB`}` };
    return { text: read(fd, open.size) };
  } catch (error) {
    return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? { absent: true } : { refused: `unreadable (${error.code ?? error.message})` };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
