// Local, bounded, read-only decision regression check. No path arguments are
// interpreted as commands, URLs or input expressions. Suitable for trusted
// local work directories, not a sandbox for a hostile concurrently changed
// filesystem.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute, parse, resolve, sep } from 'node:path';
import { parseBaseline, checkDecision } from '../src/guard.mjs';
import { parseDocument } from '../src/model.mjs';

const BASELINE_LIMIT = 256 * 1024;
const CANDIDATE_LIMIT = 128 * 1024;
const INVALID_MESSAGE = 'Invalid baseline, candidate, or invocation.';

function invalid() {
  throw new Error(INVALID_MESSAGE);
}

function absoluteLocalPath(input) {
  if (typeof input !== 'string' || input.length === 0 || input.length > 4096 ||
      input.includes('\0') || /^[\\/]{2}/.test(input) ||
      /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(input)) invalid();
  // Drive-relative paths and NTFS streams are not ordinary explicit files.
  // UNC/device names and URL-like strings are rejected on every platform.
  if (/^[A-Za-z]:(?![\\/])/.test(input)) invalid();
  if (process.platform === 'win32') {
    if (input.includes(':') && !/^[A-Za-z]:[\\/][^:]*$/.test(input)) invalid();
    if (/^[\\/]/.test(input) && !/^[A-Za-z]:/.test(input)) invalid();
  }
  const absolute = resolve(input);
  if (!isAbsolute(absolute) || /^[\\/]{2}/.test(absolute)) invalid();
  return absolute;
}

function directoryChain(absolute) {
  const { root } = parse(absolute);
  if (!root) invalid();
  const parents = [root];
  const parts = absolute.slice(root.length).split(sep);
  // The terminal component is checked as a regular file separately.
  let current = root;
  for (const part of parts.slice(0, -1)) {
    current = resolve(current, part);
    parents.push(current);
  }
  return parents.map(path => {
    const stat = lstatSync(path, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) invalid();
    return stat;
  });
}

function regular(stat, cap) {
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1n ||
      stat.size < 0n || stat.size > BigInt(cap)) invalid();
}

function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

function sameFile(left, right) {
  return sameIdentity(left, right) && left.size === right.size &&
    left.nlink === right.nlink && left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs;
}

function readStrictLocalFile(input, cap) {
  const absolute = absoluteLocalPath(input);
  const beforeParents = directoryChain(absolute);
  const before = lstatSync(absolute, { bigint: true });
  regular(before, cap);

  // NOFOLLOW prevents terminal symlink races on platforms that support it;
  // NONBLOCK prevents opening/reading a concurrently substituted FIFO hanging.
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const fd = openSync(absolute, flags);
  try {
    const opened = fstatSync(fd, { bigint: true });
    regular(opened, cap);
    if (!sameFile(before, opened)) invalid();
    const buffer = Buffer.alloc(cap + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(fd, buffer, length, buffer.length - length, length);
      if (count === 0) break;
      length += count;
    }
    if (length > cap) invalid();
    const after = fstatSync(fd, { bigint: true });
    const namedAfter = lstatSync(absolute, { bigint: true });
    regular(after, cap);
    regular(namedAfter, cap);
    const afterParents = directoryChain(absolute);
    if (!sameFile(opened, after) || !sameFile(after, namedAfter) ||
        after.size !== BigInt(length) ||
        beforeParents.length !== afterParents.length ||
        !beforeParents.every((stat, index) => sameIdentity(stat, afterParents[index]))) invalid();
    // Fatal mode reports malformed UTF-8, rather than silently replacing bytes.
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } finally {
    closeSync(fd);
  }
}

function run(args) {
  if (args.length !== 2) invalid();
  const baseline = parseBaseline(readStrictLocalFile(args[0], BASELINE_LIMIT));
  const candidate = parseDocument(readStrictLocalFile(args[1], CANDIDATE_LIMIT));
  return checkDecision(baseline, candidate);
}

try {
  const report = run(process.argv.slice(2));
  const output = JSON.stringify(report, null, 2) + '\n';
  process.stdout.write(output);
  process.exitCode = report.verdict === 'pass' ? 0 : 1;
} catch {
  // Never print underlying error messages (OS errors contain pathnames and
  // JSON parsers can include fragments of confidential input).
  process.stderr.write(INVALID_MESSAGE + '\n');
  process.exitCode = 2;
}
