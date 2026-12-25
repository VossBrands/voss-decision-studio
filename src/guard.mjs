import { normalizeDocument } from './model.mjs';
import { evaluate } from './engine.mjs';
import { parseStrictJson } from './json-strict.mjs';

const BASELINE_MAX_BYTES = 256 * 1024;
const EPSILON = 1e-9;
const CRITERION_FIELDS = ['name', 'direction', 'weight', 'min', 'max', 'threshold', 'unit'];
const RATING_FIELDS = ['value', 'low', 'high', 'evidence'];

function invalid() { throw new Error('Invalid decision baseline.'); }

/** Own enumerable data properties only: never read accessor fields. */
function fields(input, keys) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) invalid();
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== null && prototype !== Object.prototype) invalid();
  const actual = Reflect.ownKeys(input);
  if (actual.length !== keys.length || actual.some(key => !keys.includes(key))) invalid();
  const result = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid();
    result[key] = descriptor.value;
  }
  return result;
}

function normalizePolicy(input, decision) {
  const value = fields(input, ['selectedId', 'minMargin', 'requireRobust', 'requireEvidenceNotes']);
  if (typeof value.selectedId !== 'string' || !decision.options.some(option => option.id === value.selectedId)) invalid();
  if (typeof value.minMargin !== 'number' || !Number.isFinite(value.minMargin) ||
      value.minMargin < 0 || value.minMargin > 100) invalid();
  if (typeof value.requireRobust !== 'boolean' || typeof value.requireEvidenceNotes !== 'boolean') invalid();
  return {
    selectedId: value.selectedId,
    minMargin: value.minMargin === 0 ? 0 : value.minMargin,
    requireRobust: value.requireRobust,
    requireEvidenceNotes: value.requireEvidenceNotes,
  };
}

function normalizeStructure(input) {
  const root = fields(input, ['version', 'kind', 'decision', 'policy']);
  if (root.version !== 1 || root.kind !== 'decision-baseline') invalid();
  let decision;
  try {
    decision = normalizeDocument(root.decision);
  } catch {
    invalid();
  }
  return {
    version: 1,
    kind: 'decision-baseline',
    decision,
    policy: normalizePolicy(root.policy, decision),
  };
}

function equalDefinitions(a, b) {
  if (a.title !== b.title || a.context !== b.context ||
      a.criteria.length !== b.criteria.length || a.options.length !== b.options.length) return false;
  const criteria = new Map(a.criteria.map(criterion => [criterion.id, criterion]));
  for (const criterion of b.criteria) {
    const previous = criteria.get(criterion.id);
    if (!previous || CRITERION_FIELDS.some(key => previous[key] !== criterion[key])) return false;
  }
  const options = new Map(a.options.map(option => [option.id, option]));
  for (const option of b.options) {
    const previous = options.get(option.id);
    if (!previous || previous.name !== option.name || previous.note !== option.note) return false;
  }
  // Option notes describe alternatives and are part of their definition.
  // Rating evidence may change without changing the definition. Array order
  // is not part of the definition.
  return true;
}

const scoreAvailable = row => typeof row?.score === 'number' && Number.isFinite(row.score);
const check = (code, pass, detail) => ({ code, status: pass ? 'pass' : 'review', detail });

function runChecks(baseline, decision, result) {
  const policy = baseline.policy;
  const selected = result.rows.find(row => row.id === policy.selectedId);
  const ready = result.rows.filter(row => row.status === 'ready' && scoreAvailable(row));
  const peers = ready.filter(row => row.id !== policy.selectedId);
  const definition = equalDefinitions(baseline.decision, decision);
  // A threshold-excluded row may retain missing active ratings because the
  // engine gives threshold failure precedence. Treat these as incomplete for
  // the regression guard rather than quietly accepting missing assumptions.
  const missing = result.rows.filter(row => row.status === 'incomplete' || row.missing.length > 0).length;
  const uncertain = result.rows.filter(row => row.uncertain.length > 0).length;
  const completeness = missing === 0 && uncertain === 0 && ready.length >= 2 &&
    result.weightTotal > 0 && selected?.status === 'ready' && scoreAvailable(selected);
  const unique = result.leaders.length === 1 && result.leaders[0] === policy.selectedId;
  const margin = selected?.status === 'ready' && scoreAvailable(selected) && peers.length > 0
    ? selected.score - Math.max(...peers.map(row => row.score))
    : null;
  const enoughMargin = margin !== null && margin >= policy.minMargin - EPSILON;
  const robust = !policy.requireRobust || result.robustLeader === policy.selectedId;

  const active = decision.criteria.filter(criterion => criterion.weight > 0 || criterion.threshold !== null);
  const ratingByCriterion = new Map(decision.ratings.filter(rating => rating.optionId === policy.selectedId)
    .map(rating => [rating.criterionId, rating]));
  const noteCount = active.filter(criterion => {
    const rating = ratingByCriterion.get(criterion.id);
    return rating && rating.evidence.trim().length > 0;
  }).length;
  const notes = !policy.requireEvidenceNotes ||
    (selected !== undefined && noteCount === active.length);

  // Details are intentionally static/numeric; no decision titles, labels,
  // evidence, paths, notes or old/new rating values are copied into them.
  return [
    check('definition', definition, definition
      ? 'Title, context, criterion definitions and option identities/names/notes match (order ignored).'
      : 'Title, context, criterion definitions or option identities/names/notes changed. Review the decision definition.'),
    check('completeness', completeness,
      `${ready.length} comparable alternatives; ${missing} with missing required ratings; ${uncertain} with uncertain thresholds. ` +
      (result.weightTotal > 0 ? 'Positive total weight. ' : 'No positive total weight. ') +
      (selected?.status === 'ready' && scoreAvailable(selected) ? 'Selected alternative has a comparable score.' : 'Selected alternative has no comparable score.')),
    check('unique-leader', unique, unique
      ? 'Selected alternative is the unique point-score leader after threshold filtering.'
      : 'Selected alternative is not the unique point-score leader after threshold filtering.'),
    check('margin', enoughMargin, margin === null
      ? `Margin unavailable; at least two comparable alternatives including the selected one are required. Minimum: ${policy.minMargin} score points.`
      : `Observed selected-minus-next-highest comparable score: ${margin}; minimum: ${policy.minMargin} score points (1e-9 numerical tolerance).`),
    check('robustness', robust, policy.requireRobust
      ? robust
        ? 'Engine establishes conditional range dominance for the selected alternative under entered assumptions, not a real-world guarantee.'
        : 'Required conditional range dominance for the selected alternative was not established.'
      : 'Conditional range dominance is not required by this policy.'),
    check('evidence-notes', notes, policy.requireEvidenceNotes
      ? `${noteCount} of ${active.length} active selected ratings have nonblank evidence notes. Notes are not independently verified.`
      : 'Nonblank evidence notes are not required by this policy. Evidence is not independently verified.'),
  ];
}

/** Normalization includes the same checks required of a candidate. */
export function normalizeBaseline(input) {
  const baseline = normalizeStructure(input);
  const result = evaluate(baseline.decision);
  if (runChecks(baseline, baseline.decision, result).some(item => item.status !== 'pass')) {
    throw new Error('Baseline does not satisfy its policy.');
  }
  return baseline;
}

export function createBaseline(doc, policy) {
  return normalizeBaseline({ version: 1, kind: 'decision-baseline', decision: doc, policy });
}

function withinLimit(text) {
  return typeof text === 'string' && text.length <= BASELINE_MAX_BYTES &&
    new TextEncoder().encode(text).byteLength <= BASELINE_MAX_BYTES;
}

export function parseBaseline(text) {
  if (!withinLimit(text)) throw new Error('Baseline import exceeds 256 KiB or is not text.');
  let parsed;
  try { parsed = parseStrictJson(text); } catch { throw new Error('Invalid decision baseline JSON.'); }
  return normalizeBaseline(parsed);
}

export function stringifyBaseline(input) {
  const text = JSON.stringify(normalizeBaseline(input), null, 2);
  if (!withinLimit(text)) throw new Error('Baseline export exceeds 256 KiB.');
  return text;
}

const cellKey = (optionId, criterionId) => optionId + ':' + criterionId;
const compareIds = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function ratingChanges(previous, next) {
  const index = document => new Map(document.ratings.map(rating =>
    [cellKey(rating.optionId, rating.criterionId), rating]));
  const before = index(previous);
  const after = index(next);
  const keys = new Set([...before.keys(), ...after.keys()]);
  const changed = [];
  for (const key of keys) {
    const a = before.get(key);
    const b = after.get(key);
    const rating = b ?? a;
    const fields = !a ? ['added'] : !b ? ['removed'] : RATING_FIELDS.filter(field => a[field] !== b[field]);
    if (fields.length) changed.push({ optionId: rating.optionId, criterionId: rating.criterionId, fields });
  }
  return changed.sort((a, b) => compareIds(a.optionId, b.optionId) || compareIds(a.criterionId, b.criterionId));
}

function summarize(selectedId, result) {
  const selected = result.rows.find(row => row.id === selectedId);
  return {
    selectedId,
    score: selected?.status === 'ready' && scoreAvailable(selected) ? selected.score : null,
    leaders: [...result.leaders],
    robustLeader: result.robustLeader,
  };
}

/**
 * Compare a validated, policy-passing baseline against a new document.
 * A passing result is an assertion check, not an approval, signature, proof
 * of provenance, independent evidence verification or real-world guarantee.
 */
export function checkDecision(input, candidate) {
  const baseline = normalizeBaseline(input);
  const decision = normalizeDocument(candidate);
  const baselineResult = evaluate(baseline.decision);
  const candidateResult = evaluate(decision);
  const checks = runChecks(baseline, decision, candidateResult);
  return {
    version: 1,
    verdict: checks.every(item => item.status === 'pass') ? 'pass' : 'review',
    checks,
    baseline: summarize(baseline.policy.selectedId, baselineResult),
    candidate: summarize(baseline.policy.selectedId, candidateResult),
    changes: ratingChanges(baseline.decision, decision),
  };
}
