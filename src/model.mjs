import { parseStrictJson } from './json-strict.mjs';
/** Versioned decision document format. All inputs are data, never executable. */
const IMPORT_MAX_BYTES = 128 * 1024;
const NUMBER_LIMIT = 1e9;
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_-]{0,39}$(?![\s\S])/;

function reject(reason) {
  throw new Error(reason);
}

function fieldValues(record, keys) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    reject('Expected a plain record.');
  }
  const proto = Object.getPrototypeOf(record);
  if (proto !== Object.prototype && proto !== null) reject('Expected a plain record.');
  // Exact own keys only, including rejection of symbol/nonenumerable fields.
  const ownKeys = Reflect.ownKeys(record);
  if (ownKeys.length !== keys.length || ownKeys.some(key => !keys.includes(key))) {
    reject('Unexpected or missing record field.');
  }
  const values = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
      reject('Record fields must be own enumerable data.');
    }
    values[key] = descriptor.value;
  }
  return values;
}

function boundedArray(value, maximum, kind) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    reject('Expected an ordinary array.');
  }
  const length = value.length;
  if (length > maximum) reject(`Too many ${kind}.`);
  if (Reflect.ownKeys(value).length !== length + 1) reject('Invalid array fields.');
  const entries = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
      reject('Array entries must be own enumerable data.');
    }
    entries.push(descriptor.value);
  }
  return entries;
}

function text(value, max, field) {
  if (typeof value !== 'string' || value.length > max) reject(`Invalid ${field}.`);
  return value;
}

function id(value) {
  if (typeof value !== 'string' || !IDENTIFIER.test(value)) reject('Invalid identifier.');
  return value;
}

function finite(value, low, high, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) {
    reject(`Invalid ${field}.`);
  }
  return value === 0 ? 0 : value;
}

function nullableNumber(value, low, high, field) {
  return value === null ? null : finite(value, low, high, field);
}

function register(map, identifier, record) {
  if (map.has(identifier)) reject('Duplicate identifier.');
  map.set(identifier, record);
}

// Arrays are deliberately kept in document order so scoring and UI order are
// reproducible. IDs are resolved through maps, never object-prototype lookup.
export function normalizeDocument(input) {
  const source = fieldValues(input, ['version', 'title', 'context', 'criteria', 'options', 'ratings']);
  if (source.version !== 1) reject('Unsupported document version.');
  const title = text(source.title, 100, 'title');
  const context = text(source.context, 1000, 'context');
  const rawCriteria = boundedArray(source.criteria, 12, 'criteria');
  const rawOptions = boundedArray(source.options, 12, 'options');
  const rawRatings = boundedArray(source.ratings, 144, 'ratings');

  const criteriaMap = new Map();
  const criteria = rawCriteria.map(raw => {
    const c = fieldValues(raw, ['id', 'name', 'direction', 'weight', 'min', 'max', 'threshold', 'unit']);
    const criterionId = id(c.id);
    if (c.direction !== 'benefit' && c.direction !== 'cost') reject('Invalid criterion direction.');
    const min = finite(c.min, -NUMBER_LIMIT, NUMBER_LIMIT, 'minimum');
    const max = finite(c.max, -NUMBER_LIMIT, NUMBER_LIMIT, 'maximum');
    if (!(min < max)) reject('Criterion minimum must be less than maximum.');
    const criterion = {
      id: criterionId,
      name: text(c.name, 80, 'criterion name'),
      direction: c.direction,
      weight: finite(c.weight, 0, 100, 'weight'),
      min,
      max,
      threshold: nullableNumber(c.threshold, min, max, 'threshold'),
      unit: text(c.unit, 24, 'unit'),
    };
    register(criteriaMap, criterionId, criterion);
    return criterion;
  });

  const optionsMap = new Map();
  const options = rawOptions.map(raw => {
    const o = fieldValues(raw, ['id', 'name', 'note']);
    const optionId = id(o.id);
    const option = { id: optionId, name: text(o.name, 80, 'option name'), note: text(o.note, 1000, 'option note') };
    register(optionsMap, optionId, option);
    return option;
  });

  if (rawRatings.length !== criteria.length * options.length) reject('Ratings must cover every option and criterion pair.');
  const observed = new Map(options.map(option => [option.id, new Set()]));
  const ratings = rawRatings.map(raw => {
    const r = fieldValues(raw, ['optionId', 'criterionId', 'value', 'low', 'high', 'evidence']);
    const optionId = id(r.optionId);
    const criterionId = id(r.criterionId);
    const criterion = criteriaMap.get(criterionId);
    if (!optionsMap.has(optionId) || !criterion) reject('Rating references an unknown option or criterion.');
    const seen = observed.get(optionId);
    if (seen.has(criterionId)) reject('Duplicate option and criterion rating.');
    seen.add(criterionId);
    const { min, max } = criterion;
    const value = nullableNumber(r.value, min, max, 'rating value');
    const low = nullableNumber(r.low, min, max, 'rating low');
    const high = nullableNumber(r.high, min, max, 'rating high');
    if ((low === null) !== (high === null)) reject('Rating interval requires both bounds.');
    if (value === null && low !== null) reject('Missing rating cannot have an interval.');
    if (value !== null && low !== null && !(low <= value && value <= high)) {
      reject('Rating interval must enclose its value.');
    }
    return { optionId, criterionId, value, low, high, evidence: text(r.evidence, 1000, 'evidence') };
  });
  return { version: 1, title, context, criteria, options, ratings };
}

export function parseDocument(input) {
  if (typeof input !== 'string') reject('Decision import must be text.');
  // A UTF-8 encoding never uses fewer bytes than UTF-16 code units here.
  // Checking code units first avoids encoding already oversized input.
  if (input.length > IMPORT_MAX_BYTES || new TextEncoder().encode(input).byteLength > IMPORT_MAX_BYTES) {
    reject('Decision import exceeds 128 KiB.');
  }
  let parsed;
  try {
    parsed = parseStrictJson(input);
  } catch {
    reject('Invalid decision JSON.');
  }
  return normalizeDocument(parsed);
}

export function stringifyDocument(doc) {
  return JSON.stringify(normalizeDocument(doc), null, 2);
}

/** Allocate an unused valid identifier from the caller's category of IDs. */
export function makeId(prefix, items) {
  const base = id(prefix);
  const entries = boundedArray(items, 144, 'identifiers');
  const used = new Set(entries.map(item => {
    if (typeof item === 'string') return id(item);
    if (item === null || typeof item !== 'object') reject('Invalid identifier entry.');
    const descriptor = Object.getOwnPropertyDescriptor(item, 'id');
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) reject('Invalid identifier entry.');
    return id(descriptor.value);
  }));
  for (let i = 1; i <= used.size + 1; i += 1) {
    const suffix = String(i);
    const candidate = base.slice(0, 40 - suffix.length) + suffix;
    if (!used.has(candidate)) return candidate;
  }
  reject('Could not allocate identifier.');
}

function criterion(id, name, direction, weight, min, max, threshold, unit) {
  return { id, name, direction, weight, min, max, threshold, unit };
}
function option(id, name, note) { return { id, name, note }; }
function sample(optionId, criterionId, value, low, high, explanation) {
  return {
    optionId, criterionId, value, low, high,
    evidence: 'Fictional planning estimate; replace with own evidence. ' + explanation,
  };
}
function missing(optionId, criterionId, explanation) {
  return { optionId, criterionId, value: null, low: null, high: null, evidence: explanation };
}
function template(title, context, criteria, options, ratings) {
  const result = normalizeDocument({ version: 1, title, context, criteria, options, ratings });
  for (const collection of [result.criteria, result.options, result.ratings]) {
    collection.forEach(Object.freeze);
    Object.freeze(collection);
  }
  return Object.freeze(result);
}

// These scenarios and all their values are synthetic and deliberately
// different enough to demonstrate weight sensitivity and missing evidence.
export const PRESETS = Object.freeze({
  database: template(
    'Choose a database architecture',
    'Fictional exercise for a small telemetry application with a known traffic envelope. Compare measured-like latency and throughput estimates, operations workload and migration effort. These are invented examples, not verified properties of any real database or vendor.',
    [
      criterion('latency', 'Read latency (p95)', 'cost', 40, 10, 160, 120, 'ms'),
      criterion('ops', 'Operations workload', 'cost', 25, 0, 40, null, 'hours/month'),
      criterion('throughput', 'Sustained writes', 'benefit', 25, 100, 1000, 250, 'events/second'),
      criterion('migration', 'Migration effort', 'cost', 10, 0, 20, null, 'person-days'),
    ],
    [
      option('embedded', 'Embedded store', 'Single process deployment with a local data file; fictional candidate.'),
      option('service', 'Dedicated relational service', 'Separate service and storage boundary; fictional candidate.'),
      option('distributed', 'Distributed document store', 'Multiple storage nodes and asynchronous replication; fictional candidate.'),
    ],
    [
      sample('embedded', 'latency', 24, 20, 32, 'Illustrative local-load test range.'),
      sample('embedded', 'ops', 5, 3, 8, 'Illustrative monthly maintenance estimate.'),
      sample('embedded', 'throughput', 340, 300, 390, 'Illustrative sustained synthetic load range.'),
      sample('embedded', 'migration', 4, 3, 6, 'Illustrative implementation estimate.'),
      sample('service', 'latency', 54, 44, 66, 'Illustrative service round-trip envelope.'),
      sample('service', 'ops', 13, 10, 16, 'Illustrative operational workload estimate.'),
      sample('service', 'throughput', 760, 680, 820, 'Illustrative sustained synthetic load range.'),
      sample('service', 'migration', 8, 6, 11, 'Illustrative implementation estimate.'),
      sample('distributed', 'latency', 83, 67, 102, 'Illustrative replicated-read test range.'),
      sample('distributed', 'ops', 26, 22, 34, 'Illustrative multi-node maintenance estimate.'),
      sample('distributed', 'throughput', 950, 880, 990, 'Illustrative sustained synthetic load range.'),
      sample('distributed', 'migration', 14, 11, 18, 'Illustrative implementation estimate.'),
    ],
  ),
  hosting: template(
    'Choose an application hosting topology',
    'Fictional service availability exercise. A point recovery-time estimate may pass the recovery objective while its uncertainty range does not. One candidate lacks a cost estimate; the engine must not treat missing evidence as zero cost. No hosting vendor, pricing claim or production system is represented.',
    [
      criterion('cost', 'Monthly operating cost', 'cost', 35, 0, 500, 450, 'USD/month'),
      criterion('latency', 'Request latency (p95)', 'cost', 20, 20, 250, null, 'ms'),
      criterion('recovery', 'Recovery time', 'cost', 35, 0, 120, 60, 'minutes'),
      criterion('maintenance', 'Maintenance workload', 'cost', 10, 0, 24, null, 'hours/month'),
    ],
    [
      option('single', 'Single region', 'A single-region service with documented backup restoration.'),
      option('dual', 'Two-region standby', 'A separate standby region for manual failover in this exercise.'),
      option('edge', 'Distributed runtime', 'A fictional distributed execution model; commercial quote is missing.'),
    ],
    [
      sample('single', 'cost', 95, 80, 120, 'Invented baseline resource estimate.'),
      sample('single', 'latency', 105, 90, 130, 'Invented request test envelope.'),
      sample('single', 'recovery', 50, 35, 75, 'Invented range intentionally crosses the 60-minute threshold.'),
      sample('single', 'maintenance', 8, 5, 11, 'Invented workload estimate.'),
      sample('dual', 'cost', 260, 220, 310, 'Invented standby resource estimate.'),
      sample('dual', 'latency', 95, 80, 115, 'Invented request test envelope.'),
      sample('dual', 'recovery', 22, 15, 32, 'Invented failover exercise range.'),
      sample('dual', 'maintenance', 13, 10, 17, 'Invented standby health-check workload.'),
      missing('edge', 'cost', 'Not estimated. Obtain a scoped price estimate and enter it; no free-cost assumption.'),
      sample('edge', 'latency', 60, 48, 80, 'Invented request test envelope.'),
      sample('edge', 'recovery', 15, 10, 25, 'Invented recovery exercise range.'),
      sample('edge', 'maintenance', 5, null, null, 'Invented point estimate only; no interval entered.'),
    ],
  ),
  workflow: template(
    'Choose a release approval workflow',
    'Fictional team exercise using invented rehearsal outcomes. Compare the time spent on review, the fraction of release artifacts covered by audit records, time to reverse a change, and engineering effort. Use actual team observations before making any real decision.',
    [
      criterion('review', 'Review duration', 'cost', 20, 0, 120, null, 'minutes'),
      criterion('audit', 'Audit coverage', 'benefit', 35, 0, 100, 75, '%'),
      criterion('rollback', 'Rollback duration', 'cost', 30, 0, 60, 30, 'minutes'),
      criterion('effort', 'Workflow setup effort', 'cost', 15, 0, 10, null, 'person-days'),
    ],
    [
      option('manual', 'Manual sign-off', 'One reviewer records approval in a shared checklist.'),
      option('staged', 'Staged review and automated checks', 'A structured candidate review with synthetic gates and rollback drill.'),
      option('parallel', 'Parallel specialist approvals', 'Independent reviewers provide parallel technical and operational approval.'),
    ],
    [
      sample('manual', 'review', 60, 50, 80, 'Invented manual approval rehearsal.'),
      sample('manual', 'audit', 65, 55, 70, 'Invented audit record coverage; deliberately below threshold.'),
      sample('manual', 'rollback', 40, 35, 50, 'Invented restoration rehearsal; deliberately outside threshold.'),
      sample('manual', 'effort', 2, 1, 3, 'Invented configuration estimate.'),
      sample('staged', 'review', 35, 30, 42, 'Invented candidate review rehearsal.'),
      sample('staged', 'audit', 98, 95, 100, 'Invented audit record coverage.'),
      sample('staged', 'rollback', 8, 6, 10, 'Invented restoration rehearsal.'),
      sample('staged', 'effort', 5, 4, 6, 'Invented configuration estimate.'),
      sample('parallel', 'review', 80, 70, 95, 'Invented specialist approval rehearsal.'),
      sample('parallel', 'audit', 85, 80, 89, 'Invented audit record coverage.'),
      sample('parallel', 'rollback', 24, 20, 28, 'Invented restoration rehearsal.'),
      sample('parallel', 'effort', 8, 7, 9, 'Invented configuration estimate.'),
    ],
  ),
});
