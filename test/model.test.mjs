import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDocument, parseDocument, stringifyDocument, makeId, PRESETS,
} from '../src/model.mjs';

const example = () => ({
  version: 1, title: 'Synthetic decision', context: 'Fictional example.',
  criteria: [{ id: 'criterion', name: 'Test criterion', direction: 'benefit', weight: 40, min: -5, max: 10, threshold: null, unit: 'points' }],
  options: [{ id: 'option', name: 'Test option', note: 'Fictional.' }],
  ratings: [{ optionId: 'option', criterionId: 'criterion', value: 4, low: 2, high: 6, evidence: 'Synthetic estimate.' }],
});
function invalid(mutate, pattern) {
  const document = example();
  mutate(document);
  assert.throws(() => normalizeDocument(document), pattern);
}
const criterion = id => ({ ...example().criteria[0], id });
const option = id => ({ id, name: id, note: '' });
const rating = (optionId, criterionId) => ({ optionId, criterionId, value: null, low: null, high: null, evidence: '' });

test('normalization is a detached plain copy and leaves caller state untouched', () => {
  const original = example();
  const before = JSON.stringify(original);
  const copy = normalizeDocument(original);
  assert.deepEqual(copy, original);
  for (const name of ['criteria', 'options', 'ratings']) {
    assert.notEqual(copy[name], original[name]);
    assert.notEqual(copy[name][0], original[name][0]);
    assert.equal(Object.getPrototypeOf(copy[name][0]), Object.prototype);
  }
  copy.criteria[0].name = 'Changed';
  copy.ratings[0].value = 5;
  assert.equal(JSON.stringify(original), before);
});

test('empty authoring matrix, including a single empty dimension, is accepted', () => {
  for (const dimensions of [[[], []], [[criterion('c')], []], [[], [option('o')]]]) {
    const d = { version: 1, title: '', context: '', criteria: dimensions[0], options: dimensions[1], ratings: [] };
    assert.deepEqual(normalizeDocument(d), d);
  }
});

test('required record fields are exact, including nullable fields', () => {
  for (const key of Object.keys(example())) invalid(d => delete d[key], /field/);
  for (const collection of ['criteria', 'options', 'ratings']) {
    for (const key of Object.keys(example()[collection][0])) {
      invalid(d => delete d[collection][0][key], /field/);
    }
    invalid(d => { d[collection][0].extra = 'invalid'; }, /field/);
  }
  invalid(d => { d.extra = null; }, /field/);
});

test('null prototype plain records are accepted and converted to ordinary own-data objects', () => {
  const d = Object.assign(Object.create(null), example());
  d.criteria[0] = Object.assign(Object.create(null), d.criteria[0]);
  assert.deepEqual(normalizeDocument(d), example());
});

test('custom prototypes and class-based records are rejected', () => {
  assert.throws(() => normalizeDocument(null), /plain record/);
  assert.throws(() => normalizeDocument([]), /plain record/);
  assert.throws(() => normalizeDocument(new Date()), /plain record/);
  invalid(d => { d.options[0] = Object.assign(Object.create({ name: 'Inherited' }), d.options[0]); }, /plain record/);
});

test('accessors, symbols, and non-enumerable fields are not accepted or executed', () => {
  let calls = 0;
  invalid(d => {
    Object.defineProperty(d, 'title', { enumerable: true, get() { calls++; throw Error('Do not call'); } });
  }, /own enumerable data/);
  invalid(d => {
    Object.defineProperty(d.ratings[0], 'evidence', { enumerable: true, get() { calls++; throw Error('Do not call'); } });
  }, /own enumerable data/);
  invalid(d => { Object.defineProperty(d.criteria[0], 'name', { value: 'hidden', enumerable: false }); }, /own enumerable data/);
  invalid(d => { d[Symbol('extra')] = 0; }, /field/);
  invalid(d => {
    Object.defineProperty(d.options, '0', { enumerable: true, get() { calls++; throw Error('Do not call'); } });
  }, /own enumerable data/);
  assert.equal(calls, 0);
});

test('arrays must be ordinary, dense own-data arrays with no extra fields', () => {
  for (const collection of ['criteria', 'options', 'ratings']) {
    invalid(d => { d[collection] = {}; }, /ordinary array/);
    invalid(d => { delete d[collection][0]; }, /array fields/);
    invalid(d => { d[collection].extra = 'x'; }, /array fields/);
    invalid(d => { d[collection] = new (class extends Array {})(); }, /ordinary array/);
  }
});

test('version is exactly numeric 1', () => {
  for (const version of [0, 2, '1', null, true]) invalid(d => { d.version = version; }, /version/);
});

test('text boundaries match document schema and literal text is preserved', () => {
  const d = example();
  d.title = 't'.repeat(100);
  d.context = 'c'.repeat(1000);
  d.criteria[0].name = 'n'.repeat(80);
  d.criteria[0].unit = 'µ'.repeat(24);
  d.options[0].name = 'o'.repeat(80);
  d.options[0].note = 'n'.repeat(1000);
  d.ratings[0].evidence = '<script>alert(1)</script> [link](https://example.invalid/)';
  assert.deepEqual(normalizeDocument(d), d);
  invalid(d => { d.title = 'x'.repeat(101); }, /title/);
  invalid(d => { d.context = 'x'.repeat(1001); }, /context/);
  invalid(d => { d.criteria[0].name = 'x'.repeat(81); }, /criterion name/);
  invalid(d => { d.criteria[0].unit = 'x'.repeat(25); }, /unit/);
  invalid(d => { d.options[0].name = 'x'.repeat(81); }, /option name/);
  invalid(d => { d.options[0].note = 'x'.repeat(1001); }, /option note/);
  invalid(d => { d.ratings[0].evidence = 'x'.repeat(1001); }, /evidence/);
  invalid(d => { d.title = 42; }, /title/);
  invalid(d => { d.ratings[0].evidence = null; }, /evidence/);
});

test('IDs start with an ASCII letter, allow hyphens and underscores, and cap length at 40', () => {
  const d = example();
  d.criteria[0].id = 'c' + '-12'.repeat(13);
  d.ratings[0].criterionId = d.criteria[0].id;
  assert.equal(normalizeDocument(d).criteria[0].id.length, 40);
  for (const identifier of ['', '_bad', '1bad', 'bad id', 'id.with.dots', 'id\n', 'id\r\n', 'é', 'a'.repeat(41)]) {
    invalid(d => { d.criteria[0].id = identifier; }, /identifier/);
    invalid(d => { d.options[0].id = identifier; }, /identifier/);
    invalid(d => { d.ratings[0].optionId = identifier; }, /identifier/);
    invalid(d => { d.ratings[0].criterionId = identifier; }, /identifier/);
  }
});

test('same ID between option and criterion categories is allowed; duplicates within each fail', () => {
  const d = example();
  d.options[0].id = 'criterion';
  d.ratings[0].optionId = 'criterion';
  assert.equal(normalizeDocument(d).options[0].id, 'criterion');
  invalid(d => { d.options.push({ ...d.options[0] }); }, /Duplicate identifier/);
  invalid(d => { d.criteria.push({ ...d.criteria[0] }); }, /Duplicate identifier/);
});

test('prototype-like IDs are plain strings without implicit object lookups', () => {
  const d = example();
  d.criteria[0].id = 'constructor';
  d.options[0].id = 'toString';
  d.ratings[0].criterionId = 'constructor';
  d.ratings[0].optionId = 'toString';
  assert.deepEqual(normalizeDocument(d), d);
  invalid(d => { d.ratings[0].criterionId = 'constructor'; }, /unknown option or criterion/);
  invalid(d => { d.ratings[0].optionId = 'toString'; }, /unknown option or criterion/);
  assert.throws(() => parseDocument('{"version":1,"title":"x","context":"","criteria":[],"options":[],"ratings":[],"__proto__":{"polluted":true}}'), /field/);
  assert.equal({}.polluted, undefined);
});

test('criterion direction is exact, only benefit and cost', () => {
  for (const direction of ['Benefit', 'COST', '', 'asc', 1, null]) {
    invalid(d => { d.criteria[0].direction = direction; }, /direction/);
  }
  const d = example();
  d.criteria[0].direction = 'cost';
  assert.equal(normalizeDocument(d).criteria[0].direction, 'cost');
});

test('weights support fractions and inclusive 0 and 100, not arbitrary numeric coercion', () => {
  for (const weight of [0, 0.25, 100]) {
    const d = example();
    d.criteria[0].weight = weight;
    assert.equal(normalizeDocument(d).criteria[0].weight, weight);
  }
  for (const weight of [-0.1, 100.01, NaN, Infinity, '25', null]) {
    invalid(d => { d.criteria[0].weight = weight; }, /weight/);
  }
});

test('bounds permit negative values and +/-1e9 with strict min < max', () => {
  const d = example();
  d.criteria[0].min = -1e9;
  d.criteria[0].max = 1e9;
  d.ratings[0].value = -1e9;
  d.ratings[0].low = -1e9;
  d.ratings[0].high = 1e9;
  assert.equal(normalizeDocument(d).ratings[0].value, -1e9);
  for (const number of [-1e9 - 1, NaN, '0', null]) invalid(d => { d.criteria[0].min = number; }, /minimum/);
  for (const number of [1e9 + 1, Infinity, '12', null]) invalid(d => { d.criteria[0].max = number; }, /maximum/);
  invalid(d => { d.criteria[0].min = 10; }, /less than maximum/);
  invalid(d => { d.criteria[0].max = -6; }, /less than maximum/);
});

test('threshold can be null or any finite point in criterion range for either direction', () => {
  for (const direction of ['benefit', 'cost']) {
    for (const threshold of [null, -5, -1.25, 10]) {
      const d = example();
      Object.assign(d.criteria[0], { direction, threshold });
      assert.equal(normalizeDocument(d).criteria[0].threshold, threshold);
    }
  }
  for (const threshold of [-5.1, 10.1, '5', false, undefined, Infinity]) invalid(d => { d.criteria[0].threshold = threshold; }, /threshold/);
});

test('ratings permit both missing and point-only without inventing bounds', () => {
  const d = example();
  Object.assign(d.ratings[0], { value: null, low: null, high: null });
  assert.deepEqual(normalizeDocument(d).ratings[0], d.ratings[0]);
  d.ratings[0].value = 7;
  assert.equal(normalizeDocument(d).ratings[0].low, null);
  assert.equal(normalizeDocument(d).ratings[0].high, null);
});

test('ratings require finite in-bound values or explicit null', () => {
  for (const value of [NaN, Infinity, '4', false, undefined, -5.1, 10.1]) invalid(d => { d.ratings[0].value = value; }, /rating value/);
  for (const low of [NaN, Infinity, '3', false, undefined, -5.1, 10.1]) invalid(d => { d.ratings[0].low = low; }, /rating low/);
  for (const high of [NaN, Infinity, '6', false, undefined, -5.1, 10.1]) invalid(d => { d.ratings[0].high = high; }, /rating high/);
});

test('interval requires both endpoints, encloses point, and permits explicit equality', () => {
  invalid(d => { d.ratings[0].low = null; }, /both bounds/);
  invalid(d => { d.ratings[0].high = null; }, /both bounds/);
  invalid(d => { d.ratings[0].value = null; }, /Missing rating/);
  invalid(d => { d.ratings[0].low = 5; }, /enclose/);
  invalid(d => { d.ratings[0].high = 3; }, /enclose/);
  const d = example();
  d.ratings[0].low = d.ratings[0].high = d.ratings[0].value;
  assert.deepEqual(normalizeDocument(d).ratings[0], d.ratings[0]);
});

test('matrix requires exactly one rating for each pair; missing values must be explicit', () => {
  invalid(d => { d.ratings = []; }, /cover every/);
  invalid(d => { d.options.push(option('second')); }, /cover every/);
  invalid(d => { d.criteria.push(criterion('second')); }, /cover every/);
  invalid(d => { d.ratings.push({ ...d.ratings[0] }); }, /cover every/);
  invalid(d => { d.options.push(option('second')); d.ratings.push({ ...d.ratings[0] }); }, /Duplicate option and criterion/);
  invalid(d => { d.ratings[0].optionId = 'missing'; }, /unknown option or criterion/);
  invalid(d => { d.ratings[0].criterionId = 'missing'; }, /unknown option or criterion/);
  const d = example();
  d.options.push(option('second'));
  d.ratings.push(rating('second', 'criterion'));
  assert.equal(normalizeDocument(d).ratings.length, 2);
});

test('full 12x12 matrix allowed, all array limits enforced', () => {
  const d = {
    version: 1, title: 'Maximum', context: '',
    criteria: Array.from({ length: 12 }, (_, i) => criterion('c' + i)),
    options: Array.from({ length: 12 }, (_, i) => option('o' + i)),
    ratings: [],
  };
  d.ratings = d.options.flatMap(o => d.criteria.map(c => rating(o.id, c.id)));
  assert.equal(normalizeDocument(d).ratings.length, 144);
  d.ratings.push(rating('o0', 'c0'));
  assert.throws(() => normalizeDocument(d), /Too many ratings/);
  d.ratings.pop();
  d.options.push(option('o12'));
  assert.throws(() => normalizeDocument(d), /Too many options/);
  d.options.pop();
  d.criteria.push(criterion('c12'));
  assert.throws(() => normalizeDocument(d), /Too many criteria/);
});

test('document order is preserved and not sorted by identifier', () => {
  const d = example();
  d.options.unshift(option('z'));
  d.ratings.unshift(rating('z', 'criterion'));
  assert.deepEqual(normalizeDocument(d).options.map(o => o.id), ['z', 'option']);
  assert.deepEqual(normalizeDocument(d).ratings.map(r => r.optionId), ['z', 'option']);
});

test('negative zero is canonicalized as ordinary zero', () => {
  const d = example();
  d.criteria[0].weight = -0;
  d.criteria[0].threshold = -0;
  d.ratings[0].value = -0;
  d.ratings[0].low = -0;
  d.ratings[0].high = -0;
  const result = normalizeDocument(d);
  assert.equal(Object.is(result.criteria[0].weight, -0), false);
  assert.equal(Object.is(result.criteria[0].threshold, -0), false);
  for (const key of ['value', 'low', 'high']) assert.equal(Object.is(result.ratings[0][key], -0), false);
});

test('parse limit is UTF-8 size; exact 128 KiB accepted', () => {
  const json = JSON.stringify(example());
  const atLimit = json + ' '.repeat(128 * 1024 - json.length);
  assert.deepEqual(parseDocument(atLimit), example());
  assert.throws(() => parseDocument(atLimit + ' '), /128 KiB/);
  const d = { ...example(), title: 'é' };
  const multibyte = JSON.stringify(d);
  const tooManyBytes = multibyte + ' '.repeat(128 * 1024 - multibyte.length);
  assert.equal(tooManyBytes.length, 128 * 1024);
  assert.throws(() => parseDocument(tooManyBytes), /128 KiB/);
});

test('malformed JSON errors are generic and never echo imported text', () => {
  assert.throws(() => parseDocument('malformed-secret-marker'), { message: 'Invalid decision JSON.' });
  assert.throws(() => parseDocument(null), /must be text/);
  assert.throws(() => parseDocument('[]'), /plain record/);
});

test('stringify validates and round-trips documents within import limits', () => {
  const output = stringifyDocument(example());
  assert.match(output, /^\{\n  "version": 1,/);
  assert.deepEqual(parseDocument(output), example());
  assert.equal(stringifyDocument(parseDocument(output)), output);
  assert.throws(() => stringifyDocument({ ...example(), version: 2 }), /version/);
});

test('makeId allocates unique valid identifiers, including maximum-length prefixes', () => {
  assert.equal(makeId('option', []), 'option1');
  assert.equal(makeId('option', [option('option1'), 'option2', option('option4')]), 'option3');
  const maxPrefix = 'a'.repeat(40);
  const first = makeId(maxPrefix, []);
  assert.equal(first.length, 40);
  assert.notEqual(makeId(maxPrefix, [first]), first);
  assert.throws(() => makeId('bad prefix', []), /identifier/);
  let calls = 0;
  assert.throws(() => makeId('o', [{ get id() { calls++; return 'o1'; } }]), /identifier entry/);
  assert.equal(calls, 0);
});

test('presets are complete fictional validated templates and copied before edits', () => {
  assert.deepEqual(Object.keys(PRESETS), ['database', 'hosting', 'workflow']);
  for (const d of Object.values(PRESETS)) {
    assert.deepEqual(normalizeDocument(d), d);
    assert.deepEqual(parseDocument(stringifyDocument(d)), d);
    assert.match(d.context, /fictional/i);
    assert.equal(d.ratings.length, d.criteria.length * d.options.length);
    assert.ok(Object.isFrozen(d));
    assert.ok(Object.isFrozen(d.criteria[0]));
    assert.ok(Object.isFrozen(d.options[0]));
    assert.ok(Object.isFrozen(d.ratings[0]));
    const copy = normalizeDocument(d);
    copy.options[0].name = 'Changed';
    assert.notEqual(d.options[0].name, copy.options[0].name);
    for (const r of d.ratings.filter(r => r.value !== null)) {
      assert.match(r.evidence, /fictional planning estimate/i);
    }
  }
  assert.ok(PRESETS.hosting.ratings.some(r => r.value === null && r.evidence.includes('Not estimated')));
  assert.ok(PRESETS.hosting.ratings.some(r => r.value !== null && r.low === null && r.high === null));
});

test('decision import rejects duplicate literal and escaped object keys', () => {
  const raw = stringifyDocument(PRESETS.database);
  const duplicated = raw.replace('"version": 1', '"version": 1, "version": 1');
  assert.throws(() => parseDocument(duplicated));
  const escaped = raw.replace('"version": 1', '"version": 1, "\\u0076ersion": 1');
  assert.throws(() => parseDocument(escaped));
  const nested = raw.replace('"weight": 40', '"weight": 40, "weight": 1');
  assert.throws(() => parseDocument(nested));
});
