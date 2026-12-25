import { normalizeDocument } from './model.mjs';

const EPSILON = 1e-9;
const roundBoundary = (value, max) => Math.min(max, Math.max(0, value));

function normalizedValue(criterion, value) {
  if (value === null) return null;
  const numerator = criterion.direction === 'benefit'
    ? value - criterion.min
    : criterion.max - value;
  return roundBoundary(numerator / (criterion.max - criterion.min), 1);
}

const active = (criterion) => criterion.weight > 0 || criterion.threshold !== null;
const hasRange = (rating) => rating.low !== null && rating.high !== null;

function passesThreshold(criterion, value) {
  return criterion.direction === 'benefit' ? value >= criterion.threshold : value <= criterion.threshold;
}

function crossesThreshold(criterion, rating) {
  if (criterion.threshold === null || !hasRange(rating)) return false;
  // Exactly on the threshold is a pass. Only a range that includes both
  // passing and failing scenarios is uncertain.
  return passesThreshold(criterion, rating.low) !== passesThreshold(criterion, rating.high);
}

function certainlyFailsThreshold(criterion, rating) {
  return criterion.threshold !== null && hasRange(rating) &&
    !passesThreshold(criterion, rating.low) && !passesThreshold(criterion, rating.high);
}

function indexRatings(document) {
  const byOption = new Map(document.options.map((option) => [option.id, new Map()]));
  for (const rating of document.ratings) {
    byOption.get(rating.optionId).set(rating.criterionId, rating);
  }
  return byOption;
}

function evaluateNormalized(document) {
  const weightTotal = document.criteria.reduce((sum, criterion) => sum + criterion.weight, 0);
  const ratings = indexRatings(document);
  const proofs = new Map();
  const rows = document.options.map((option) => {
    const byCriterion = ratings.get(option.id);
    const failed = [];
    const uncertain = [];
    const missing = [];
    let evidenceCount = 0;
    let point = 0;
    let lower = 0;
    let upper = 0;
    let certainlyExcluded = false;
    let completeRanges = true;
    const contributions = document.criteria.map((criterion) => {
      const rating = byCriterion.get(criterion.id);
      // Evidence is a supplied text note, not an independent validation of a
      // claim. A note explaining an unavailable value is still a note.
      if (rating.evidence.trim().length > 0) evidenceCount += 1;

      if (active(criterion) && !hasRange(rating)) completeRanges = false;
      if (rating.value === null) {
        if (active(criterion)) missing.push(criterion.id);
        return { criterionId: criterion.id, normalized: null, contribution: null };
      }

      if (criterion.threshold !== null) {
        if (!passesThreshold(criterion, rating.value)) failed.push(criterion.id);
        if (crossesThreshold(criterion, rating)) uncertain.push(criterion.id);
        if (certainlyFailsThreshold(criterion, rating)) certainlyExcluded = true;
      }

      const normalized = normalizedValue(criterion, rating.value);
      const share = weightTotal > 0 ? criterion.weight / weightTotal : null;
      const contribution = share === null ? null : normalized * share * 100;

      if (share !== null && share > 0) {
        // A point-only rating is a singleton *scenario* for display, not
        // evidence of a zero-uncertainty interval for robustness.
        const a = normalizedValue(criterion, hasRange(rating) ? rating.low : rating.value);
        const b = normalizedValue(criterion, hasRange(rating) ? rating.high : rating.value);
        point += contribution;
        lower += Math.min(a, b) * share * 100;
        upper += Math.max(a, b) * share * 100;
      }

      return { criterionId: criterion.id, normalized, contribution };
    });

    const status = failed.length ? 'excluded' : missing.length ? 'incomplete' : 'ready';
    const scored = weightTotal > 0 && missing.length === 0;
    proofs.set(option.id, { certainlyExcluded, completeRanges });
    return {
      id: option.id,
      name: option.name,
      status,
      score: scored ? roundBoundary(point, 100) : null,
      lower: scored ? roundBoundary(lower, 100) : null,
      upper: scored ? roundBoundary(upper, 100) : null,
      contributions,
      failed,
      uncertain,
      missing,
      evidenceCount,
    };
  });

  const eligible = rows.filter(row => row.status === 'ready' && row.score !== null);
  const best = eligible.length ? Math.max(...eligible.map(row => row.score)) : null;
  // Preserve document order in ties. Compare to the actual maximum rather than
  // pairwise chaining near-equal scores, which can produce order dependence.
  const leaders = best === null ? [] : eligible
    .filter(row => best - row.score <= EPSILON)
    .map(row => row.id);

  const candidate = leaders.length === 1 && rows.find(row => row.id === leaders[0]);
  let robustLeader = null;
  if (candidate &&
      !rows.some(row => row.status === 'incomplete' || row.uncertain.length > 0) &&
      rows.filter(row => !proofs.get(row.id).certainlyExcluded)
        .every(row => proofs.get(row.id).completeRanges && row.lower !== null && row.upper !== null) &&
      rows.filter(row => row.id !== candidate.id && !proofs.get(row.id).certainlyExcluded)
        // Use the same tiny numerical tolerance used in point-score ties. This
        // makes a floating-point rounding difference insufficient proof.
        .every(row => candidate.lower - row.upper > EPSILON)) {
    robustLeader = candidate.id;
  }

  const notes = [
    'Scores are weighted linear preferences on the supplied ranges, not probabilities or guarantees.',
    'Evidence counts supplied nonblank notes, not independently verified claims.',
    'Point-only ratings use their point for display bounds; explicit ranges are required for robustness.',
  ];
  if (weightTotal === 0) notes.push('Total weight is zero; no point or interval scores are defined.');
  if (document.criteria.length === 0 || document.options.length === 0) {
    notes.push('Add criteria and alternatives to make a comparison.');
  }
  if (rows.some(row => row.missing.length > 0)) {
    notes.push('Missing active ratings are not imputed; affected scores are undefined.');
  }
  if (rows.some(row => row.status === 'excluded')) {
    notes.push('Known point threshold failures exclude alternatives from point leadership, even if scores can be calculated.');
  }
  if (rows.some(row => row.uncertain.length > 0)) {
    notes.push('A supplied interval crosses at least one pass/fail threshold; point eligibility does not establish interval eligibility.');
  }
  if (leaders.length > 1) notes.push('Point leaders tie within 1e-9 score points.');
  if (leaders.length > 0 && robustLeader === null) {
    notes.push('The conservative interval-dominance checks do not establish a robust leader.');
  }
  if (robustLeader !== null) {
    notes.push('The leading alternative strictly dominates the checked competitor bounds under supplied ranges and weights only.');
  }

  return { rows, weightTotal, leaders, robustLeader, notes };
}

/**
 * Pure, deterministic evaluation of a bounded validated decision document.
 * Lower/upper are extrema of the weighted linear score under independently
 * varying provided rating intervals; they are not confidence intervals.
 */
export function evaluate(doc) {
  return evaluateNormalized(normalizeDocument(doc));
}

function sameLeaderSet(a, b) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * One-way sensitivity at a discrete 5-point weight grid. Redistributes the
 * remaining 100% proportionally over the unchanged criteria. No probability
 * or exact switching threshold is implied.
 */
export function sensitivity(doc, criterionId) {
  const document = normalizeDocument(doc);
  if (!document.criteria.some(criterion => criterion.id === criterionId)) {
    throw new Error('Unknown sensitivity criterion.');
  }
  const otherWeight = document.criteria
    .filter(criterion => criterion.id !== criterionId)
    .reduce((sum, criterion) => sum + criterion.weight, 0);
  const notes = [
    'One-way weight grid: 0, 5, …, 100%; other weights are rescaled proportionally.',
    'Switch markers indicate observed grid positions only, not exact crossing thresholds.',
    'Scores for ineligible alternatives are omitted; the grid is not a probability distribution.',
  ];
  if (otherWeight === 0) {
    notes.push('Other criteria have zero combined weight; comparison is undefined below 100% selected weight.');
  }
  const points = [];
  const switches = [];
  let prior = null;

  for (let weight = 0; weight <= 100; weight += 5) {
    if (otherWeight === 0 && weight < 100) {
      points.push({
        weight,
        leaders: [],
        scores: document.options.map(option => ({ id: option.id, score: null })),
      });
      continue;
    }
    const criteria = document.criteria.map(criterion => ({
      ...criterion,
      weight: criterion.id === criterionId
        ? weight
        : otherWeight === 0 ? 0 : (criterion.weight / otherWeight) * (100 - weight),
    }));
    const result = evaluateNormalized({ ...document, criteria });
    const point = {
      weight,
      leaders: result.leaders,
      scores: result.rows.map(row => ({
        id: row.id,
        score: row.status === 'ready' ? row.score : null,
      })),
    };
    if (prior !== null && !sameLeaderSet(prior, point.leaders)) switches.push(weight);
    prior = point.leaders;
    points.push(point);
  }

  return { criterionId, points, switches, notes };
}
