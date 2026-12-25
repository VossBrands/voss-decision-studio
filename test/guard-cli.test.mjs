import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkDecision, createBaseline, stringifyBaseline } from '../src/guard.mjs';
import { normalizeDocument, stringifyDocument } from '../src/model.mjs';

const script = fileURLToPath(new URL('../scripts/decision-guard.mjs', import.meta.url));
const genericError = 'Invalid baseline, candidate, or invocation.\n';
const baselineLimit = 256 * 1024;
const candidateLimit = 128 * 1024;

function fictionalDecision() {
  return normalizeDocument({
    version: 1, title: 'Fictional release path', context: 'Synthetic decision for CLI tests.',
    criteria: [{ id: 'readiness', name: 'Readiness', direction: 'benefit', weight: 100, min: 0, max: 100, threshold: null, unit: 'points' }],
    options: [
      { id: 'selected', name: 'Option A', note: 'Fictional selected alternative.' },
      { id: 'other', name: 'Option B', note: 'Fictional comparison alternative.' },
    ],
    ratings: [
      { optionId: 'selected', criterionId: 'readiness', value: 90, low: 85, high: 95, evidence: 'Synthetic evidence for A.' },
      { optionId: 'other', criterionId: 'readiness', value: 60, low: 55, high: 65, evidence: 'Synthetic evidence for B.' },
    ],
  });
}

const policy = { selectedId: 'selected', minMargin: 20, requireRobust: true, requireEvidenceNotes: true };

function fixture(t) {
  // Canonicalize the platform temporary directory (e.g. /var on macOS is
  // commonly a symlink) to keep positive fixtures free of linked parents.
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'decision-guard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const document = fictionalDecision();
  const baseline = createBaseline(document, policy);
  const baselinePath = join(dir, 'baseline synthetic.json');
  const candidatePath = join(dir, 'candidate & synthetic.json');
  writeFileSync(baselinePath, stringifyBaseline(baseline));
  writeFileSync(candidatePath, stringifyDocument(document));
  return { dir, document, baseline, baselinePath, candidatePath };
}

function cli(args, cwd) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd, encoding: 'utf8', timeout: 6000, maxBuffer: 1024 * 1024, windowsHide: true,
  });
  assert.equal(result.error, undefined, 'CLI process must exit without spawn or timeout error');
  assert.equal(result.signal, null, 'CLI must not terminate from a signal');
  return result;
}

function assertInvalid(result) {
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, genericError);
}

function writePadded(path, text, cap) {
  const remaining = cap - Buffer.byteLength(text);
  assert.ok(remaining >= 0);
  writeFileSync(path, text + ' '.repeat(remaining));
}

function brokenUtf8(text) {
  const bytes = Buffer.from(text, 'utf8');
  const location = bytes.indexOf(Buffer.from('Synthetic'));
  assert.ok(location >= 0, 'Fixture marker must exist');
  bytes[location] = 0xff; // Illegal UTF-8 byte in a JSON string.
  return bytes;
}

test('actual CLI exits 0 for a passing baseline and emits deterministic recomputed JSON', t => {
  const f = fixture(t);
  const originalBaseline = readFileSync(f.baselinePath);
  const originalCandidate = readFileSync(f.candidatePath);
  const first = cli([f.baselinePath, f.candidatePath]);
  const repeat = cli([f.baselinePath, f.candidatePath]);
  assert.equal(first.status, 0);
  assert.equal(first.stderr, '');
  assert.equal(first.stdout, repeat.stdout);
  assert.equal(first.stdout, JSON.stringify(checkDecision(f.baseline, f.document), null, 2) + '\n');
  assert.equal(repeat.status, 0);
  assert.deepEqual(readFileSync(f.baselinePath), originalBaseline);
  assert.deepEqual(readFileSync(f.candidatePath), originalCandidate);
  assert.equal(first.stdout.includes(f.dir), false);
});

test('relative paths containing spaces and shell metacharacters are plain file arguments', t => {
  const f = fixture(t);
  const result = cli(['./baseline synthetic.json', './candidate & synthetic.json'], f.dir);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).verdict, 'pass');
  assert.equal(result.stderr, '');
});

test('actual CLI exits 1 for valid candidate regression; raw changed evidence never leaks', t => {
  const f = fixture(t);
  const candidate = normalizeDocument(f.document);
  candidate.ratings[0].value = 45;
  candidate.ratings[0].low = 40;
  candidate.ratings[0].high = 50;
  candidate.ratings[0].evidence = 'SYNTHETIC_PRIVATE_MARKER_NOT_FOR_REPORT';
  writeFileSync(f.candidatePath, stringifyDocument(candidate));
  const result = cli([f.baselinePath, f.candidatePath]);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), checkDecision(f.baseline, candidate));
  assert.equal(JSON.parse(result.stdout).verdict, 'review');
  assert.equal(result.stdout.includes('SYNTHETIC_PRIVATE_MARKER_NOT_FOR_REPORT'), false);
  assert.equal(result.stdout.includes(f.dir), false);
});

test('definition drift produces review rather than invalid or automatic baseline replacement', t => {
  const f = fixture(t);
  const candidate = normalizeDocument(f.document);
  candidate.criteria[0].weight = 80;
  writeFileSync(f.candidatePath, stringifyDocument(candidate));
  const original = readFileSync(f.baselinePath);
  const result = cli([f.baselinePath, f.candidatePath]);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).checks.find(check => check.code === 'definition').status, 'review');
  assert.deepEqual(readFileSync(f.baselinePath), original);
});

test('CLI requires exactly two arguments and reports only a generic invalid message', t => {
  const f = fixture(t);
  for (const args of [[], [f.baselinePath], [f.baselinePath, f.candidatePath, 'extra'], ['--help']]) {
    assertInvalid(cli(args));
  }
});

test('missing or nonregular paths are rejected and their names never printed', t => {
  const f = fixture(t);
  const badPath = join(f.dir, 'SYNTHETIC_PRIVATE_FILENAME');
  assertInvalid(cli([badPath, f.candidatePath]));
  assertInvalid(cli([f.baselinePath, badPath]));
  mkdirSync(badPath);
  assertInvalid(cli([badPath, f.candidatePath]));
  assertInvalid(cli([f.baselinePath, badPath]));
  if (process.platform === 'linux') {
    assertInvalid(cli([f.baselinePath, '/dev/null']));
  }
});

test('URL, UNC and drive-relative names do not resolve to inputs', t => {
  const f = fixture(t);
  for (const name of ['https://example.invalid/candidate.json', '//invalid-share.invalid/file.json', '\\\\invalid-share.invalid\\file.json', 'C:relative-file.json']) {
    assertInvalid(cli([f.baselinePath, name]));
  }
});

test('malformed JSON and invalid decision schema exit 2 without exposing data', t => {
  const f = fixture(t);
  writeFileSync(f.candidatePath, 'invalid SYNTHETIC_PRIVATE_MARKER');
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
  const invalid = { ...f.document, extra: 'SYNTHETIC_PRIVATE_MARKER' };
  writeFileSync(f.candidatePath, JSON.stringify(invalid));
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
  writeFileSync(f.candidatePath, stringifyDocument(f.document));
  writeFileSync(f.baselinePath, '{"invalid":"SYNTHETIC_PRIVATE_MARKER"}');
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
});

test('baseline that does not satisfy its own policy is invalid, not accepted as guard reference', t => {
  const f = fixture(t);
  const invalid = { ...f.baseline, policy: { ...policy, minMargin: 99 } };
  writeFileSync(f.baselinePath, JSON.stringify(invalid));
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
});

test('fatal UTF-8 decoding rejects broken bytes inside otherwise valid JSON strings', t => {
  const f = fixture(t);
  const baselineText = stringifyBaseline(f.baseline);
  const candidateText = stringifyDocument(f.document);
  writeFileSync(f.candidatePath, brokenUtf8(candidateText));
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
  writeFileSync(f.candidatePath, candidateText);
  writeFileSync(f.baselinePath, brokenUtf8(baselineText));
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
});

test('exact file byte limits pass; either one byte over limit is invalid', t => {
  const f = fixture(t);
  const baselineText = stringifyBaseline(f.baseline);
  const candidateText = stringifyDocument(f.document);
  writePadded(f.baselinePath, baselineText, baselineLimit);
  writePadded(f.candidatePath, candidateText, candidateLimit);
  assert.equal(cli([f.baselinePath, f.candidatePath]).status, 0);
  writePadded(f.candidatePath, candidateText, candidateLimit + 1);
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
  writePadded(f.candidatePath, candidateText, candidateLimit);
  writePadded(f.baselinePath, baselineText, baselineLimit + 1);
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
});

test('empty files are rejected', t => {
  const f = fixture(t);
  writeFileSync(f.candidatePath, '');
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
});

const unsupportedLink = error => ['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error?.code);

test('terminal symbolic links are rejected on either input', t => {
  const f = fixture(t);
  const baselineLink = join(f.dir, 'baseline-link.json');
  const candidateLink = join(f.dir, 'candidate-link.json');
  try {
    symlinkSync(f.baselinePath, baselineLink, 'file');
    symlinkSync(f.candidatePath, candidateLink, 'file');
  } catch (error) {
    if (unsupportedLink(error)) return t.skip('File symbolic links unavailable on this host.');
    throw error;
  }
  assertInvalid(cli([baselineLink, f.candidatePath]));
  assertInvalid(cli([f.baselinePath, candidateLink]));
});

test('symbolic-link or junction parent is rejected even when terminal file is ordinary', t => {
  const f = fixture(t);
  const original = join(f.dir, 'ordinary-parent');
  const linked = join(f.dir, 'linked-parent');
  mkdirSync(original);
  writeFileSync(join(original, 'data.json'), stringifyDocument(f.document));
  try {
    symlinkSync(original, linked, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (unsupportedLink(error)) return t.skip('Directory symbolic links unavailable on this host.');
    throw error;
  }
  assert.equal(cli([f.baselinePath, join(original, 'data.json')]).status, 0);
  assertInvalid(cli([f.baselinePath, join(linked, 'data.json')]));
});

test('hard-linked regular files are not accepted under either original or alias paths', t => {
  const f = fixture(t);
  const alias = join(f.dir, 'candidate-alias.json');
  try {
    linkSync(f.candidatePath, alias);
  } catch (error) {
    if (unsupportedLink(error)) return t.skip('Hard links unavailable on this host.');
    throw error;
  }
  assertInvalid(cli([f.baselinePath, f.candidatePath]));
  assertInvalid(cli([f.baselinePath, alias]));
});

test('FIFO is rejected promptly instead of waiting for an input writer', t => {
  if (process.platform === 'win32') return t.skip('POSIX FIFO fixture.');
  const f = fixture(t);
  const fifo = join(f.dir, 'synthetic-fifo');
  const creation = spawnSync('mkfifo', [fifo], { encoding: 'utf8', timeout: 1000 });
  if (creation.error?.code === 'ENOENT') return t.skip('mkfifo unavailable on host.');
  assert.equal(creation.status, 0);
  assertInvalid(cli([f.baselinePath, fifo]));
});
