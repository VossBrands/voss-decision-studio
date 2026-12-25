/** Decision insight rendering. No model or analysis objects are mutated. */
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_OPTIONS = 12;
const MAX_CRITERIA = 12;
const MAX_POINTS = 21;
const TIE_EPSILON = 1e-9;
const COLORS = Object.freeze([
  '#007f69', '#7651c9', '#176ab2', '#a15c00', '#b84770', '#087f9a',
  '#607712', '#a54a2a', '#5364bf', '#be3c35', '#66788b', '#8b3da1',
]);

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function displayNumber(value) {
  if (!finiteNumber(value)) return '—';
  if (Object.is(value, -0)) return '0';
  // Preserve the supplied finite number rather than turning a tiny value into zero.
  return String(value);
}

export function displayScore(value) {
  return finiteNumber(value) ? value.toFixed(2) : '—';
}

function clampScore(value) {
  if (!finiteNumber(value) || value < -TIE_EPSILON || value > 100 + TIE_EPSILON) return null;
  return Math.max(0, Math.min(100, value));
}

/** Only ready, scored rows are ranked. Ties use the engine's specified epsilon. */
export function rankRows(rows) {
  const bounded = safeArray(rows).slice(0, MAX_OPTIONS);
  const byScore = bounded.map((row, index) => ({ row, index }))
    .filter(({ row }) => row.status === 'ready' && finiteNumber(row.score))
    .sort((a, b) => b.row.score - a.row.score || a.index - b.index);
  const sorted = [];
  const ranks = new Map();
  // Group against the highest score in each tie group, avoiding a non-transitive
  // epsilon comparator that can reorder the true top score unexpectedly.
  for (let start = 0; start < byScore.length;) {
    let end = start + 1;
    while (end < byScore.length && Math.abs(byScore[start].row.score - byScore[end].row.score) <= TIE_EPSILON) end += 1;
    const group = byScore.slice(start, end).sort((a, b) => a.index - b.index);
    for (const entry of group) {
      ranks.set(entry.row.id, start + 1);
      sorted.push(entry);
    }
    start = end;
  }
  const ranked = sorted.map(({ row }) => ({ row, rank: ranks.get(row.id) }));
  ranked.push(...bounded.filter(row => !ranks.has(row.id)).map(row => ({ row, rank: null })));
  return ranked;
}

/** Counts only active inputs (positively weighted or threshold-constrained). */
export function rangeCoverage(doc, optionId) {
  const active = safeArray(doc?.criteria).slice(0, MAX_CRITERIA)
    .filter(criterion => criterion.weight > 0 || criterion.threshold !== null);
  const ratings = safeArray(doc?.ratings);
  let explicit = 0;
  let pointOnly = 0;
  let missing = 0;
  for (const criterion of active) {
    const rating = ratings.find(candidate => candidate.optionId === optionId && candidate.criterionId === criterion.id);
    if (!finiteNumber(rating?.value)) {
      missing += 1;
    } else if (finiteNumber(rating.low) && finiteNumber(rating.high)) {
      explicit += 1;
    } else {
      pointOnly += 1;
    }
  }
  return { active: active.length, explicit, pointOnly, missing };
}

function el(doc, tag, cls, content) {
  const element = doc.createElement(tag);
  if (cls) element.className = cls;
  if (content !== undefined) element.textContent = content;
  return element;
}

function svgEl(doc, tag, attrs = {}, content) {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  if (content !== undefined) element.textContent = content;
  return element;
}

function section(doc, heading) {
  const block = el(doc, 'section', 'visuals-section');
  block.append(el(doc, 'h3', 'visuals-heading', heading));
  return block;
}

function scrollRegion(doc, name, content) {
  const scroll = el(doc, 'div', 'visuals-scroll');
  scroll.setAttribute('tabindex', '0');
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', name);
  scroll.append(content);
  return scroll;
}

function tableHeader(doc, table, caption, labels) {
  table.append(el(doc, 'caption', 'visuals-caption', caption));
  const head = el(doc, 'thead');
  const row = el(doc, 'tr');
  for (const label of labels) {
    const th = el(doc, 'th', '', label);
    th.setAttribute('scope', 'col');
    row.append(th);
  }
  head.append(row);
  table.append(head);
  const body = el(doc, 'tbody');
  table.append(body);
  return body;
}

function noteList(doc, notes) {
  const filtered = safeArray(notes).filter(note => typeof note === 'string');
  if (!filtered.length) return null;
  const list = el(doc, 'ul', 'visuals-notes');
  filtered.forEach(note => list.append(el(doc, 'li', '', note)));
  return list;
}

function summaryStat(doc, caption, main, small) {
  const card = el(doc, 'div', 'visuals-stat');
  card.append(
    el(doc, 'span', 'visuals-stat-label', caption),
    el(doc, 'strong', 'visuals-stat-value', main),
    el(doc, 'p', 'visuals-copy', small),
  );
  return card;
}

function makeSummary(doc, result, names, rows) {
  const block = section(doc, 'Decision snapshot');
  const ready = rows.filter(row => row.status === 'ready' && finiteNumber(row.score));
  const readyIds = new Set(ready.map(row => row.id));
  const leaders = safeArray(result?.leaders).filter(id => readyIds.has(id));
  const robustId = typeof result?.robustLeader === 'string' && leaders.includes(result.robustLeader) ? result.robustLeader : null;
  const leaderNames = leaders.map(id => names.get(id) || id);
  const grid = el(doc, 'div', 'visuals-summary');
  grid.append(
    summaryStat(doc, 'Point-score leader', leaderNames.length ? leaderNames.join(' / ') : 'Unavailable',
      leaderNames.length > 1 ? 'Tied within 1e-9 score points.' : 'Weighted point estimate, not an approved decision.'),
    summaryStat(doc, 'Range robustness', robustId ? names.get(robustId) || robustId : 'Not demonstrated',
      robustId ? 'Engine verifies strict scenario-range separation under entered assumptions.' : 'No robust leader established by the engine.'),
    summaryStat(doc, 'Comparable alternatives', `${ready.length} / ${rows.length}`,
      `${displayNumber(result?.weightTotal)} input weight total; scores normalize to 100.`),
  );
  block.append(grid);
  const notes = noteList(doc, result?.notes);
  if (notes) block.append(notes);
  return block;
}

function scoreMeter(doc, row, coverage) {
  const point = clampScore(row.score);
  if (point === null) return el(doc, 'p', 'visuals-copy', 'No score available; missing or unsupported comparison is not zero.');
  const lower = clampScore(row.lower);
  const upper = clampScore(row.upper);
  const hasInterval = lower !== null && upper !== null && upper >= lower;
  const label = hasInterval
    ? `Point score ${displayScore(row.score)} out of 100; scenario range ${displayScore(row.lower)} to ${displayScore(row.upper)}; ${coverage.explicit} explicit active ranges.`
    : `Point score ${displayScore(row.score)} out of 100; range unavailable.`;
  const svg = svgEl(doc, 'svg', {
    class: 'score-meter', width: '100%', height: 24, viewBox: '0 0 100 24',
    preserveAspectRatio: 'none', role: 'img', 'aria-label': label,
  });
  svg.append(svgEl(doc, 'title', {}, label));
  const inactive = row.status !== 'ready';
  const accent = inactive ? '#8190a3' : '#008a73';
  svg.append(svgEl(doc, 'rect', { x: 0, y: 2, width: 100, height: 7, rx: 2, fill: '#e4eaf0' }));
  if (point > 0) svg.append(svgEl(doc, 'rect', { x: 0, y: 2, width: point, height: 7, rx: 2, fill: accent }));
  // Interval is a separate track, not a filled area or probabilistic confidence band.
  if (hasInterval) {
    svg.append(svgEl(doc, 'rect', { x: 0, y: 16, width: 100, height: 2, fill: '#e4eaf0' }));
    const stroke = coverage.explicit === coverage.active && coverage.active > 0 ? '#7651c9' : '#687f97';
    const intervalAttrs = { stroke, 'stroke-width': 2, 'stroke-linecap': 'round' };
    if (coverage.pointOnly > 0) intervalAttrs['stroke-dasharray'] = '2 2';
    svg.append(svgEl(doc, 'line', { x1: lower, y1: 17, x2: upper, y2: 17, ...intervalAttrs }));
    for (const edge of lower === upper ? [lower] : [lower, upper]) {
      svg.append(svgEl(doc, 'line', { x1: edge, y1: 13, x2: edge, y2: 21, stroke, 'stroke-width': 0.8 }));
    }
    svg.append(svgEl(doc, 'line', { x1: point, y1: 12, x2: point, y2: 22, stroke: '#17344d', 'stroke-width': 0.9 }));
  }
  return svg;
}

function statusText(status) {
  if (status === 'ready') return 'Ready';
  if (status === 'excluded') return 'Threshold excluded';
  return 'Incomplete';
}

function flagList(doc, row, criteriaById) {
  const names = ids => safeArray(ids).map(id => criteriaById.get(id)?.name || id).join(', ');
  const entries = [
    ['Threshold failed at point estimate', row.failed],
    ['Entered range can cross threshold', row.uncertain],
    ['Missing required input', row.missing],
  ];
  const list = el(doc, 'ul', 'score-flags');
  for (const [label, ids] of entries) {
    if (safeArray(ids).length) list.append(el(doc, 'li', '', `${label}: ${names(ids)}.`));
  }
  return entries.some(([, ids]) => safeArray(ids).length) ? list : null;
}

function rangeDescription(row, coverage) {
  if (!finiteNumber(row.lower) || !finiteNumber(row.upper)) return 'Scenario interval unavailable.';
  const range = `${displayScore(row.lower)}–${displayScore(row.upper)} scenario score`;
  if (coverage.missing > 0) return `${range}; required input missing. Do not treat this as robust evidence.`;
  if (coverage.active === 0) return `${range}; no active range assumptions.`;
  if (coverage.explicit === coverage.active) return `${range}; all active inputs have explicitly entered ranges.`;
  if (coverage.explicit === 0) return `${range}; point-only assumptions, no explicit active ranges.`;
  return `${range}; ${coverage.pointOnly} active point-only input(s) held at their point estimate.`;
}

function contributionDetails(doc, document, row) {
  const criteria = safeArray(document?.criteria).slice(0, MAX_CRITERIA);
  if (!criteria.length) return null;
  const details = el(doc, 'details', 'score-contributions');
  details.setAttribute('data-option-id', row.id);
  details.append(el(doc, 'summary', '', 'Inspect criteria, contribution and evidence'));
  const table = el(doc, 'table', 'sensitivity-table');
  const body = tableHeader(doc, table, `Inputs for ${row.name}`, ['Criterion', 'Entered point', 'Entered range', 'Weight', 'Score contribution', 'Evidence note']);
  const contributions = safeArray(row.contributions);
  for (const criterion of criteria) {
    const rating = safeArray(document.ratings).find(value => value.optionId === row.id && value.criterionId === criterion.id);
    const contribution = contributions.find(value => value.criterionId === criterion.id);
    const unit = criterion.unit ? ` ${criterion.unit}` : '';
    const point = finiteNumber(rating?.value) ? displayNumber(rating.value) + unit : 'Missing';
    const range = finiteNumber(rating?.low) && finiteNumber(rating?.high)
      ? `${displayNumber(rating.low)}–${displayNumber(rating.high)}${unit}` : finiteNumber(rating?.value) ? 'Point only' : '—';
    const rowElement = el(doc, 'tr');
    const heading = el(doc, 'th', '', criterion.name);
    heading.setAttribute('scope', 'row');
    rowElement.append(heading);
    const enteredEvidence = typeof rating?.evidence === 'string' && rating.evidence.trim() ? rating.evidence : 'No evidence note';
    for (const content of [point, range, displayNumber(criterion.weight), displayScore(contribution?.contribution), enteredEvidence]) {
      rowElement.append(el(doc, 'td', '', content));
    }
    body.append(rowElement);
  }
  details.append(scrollRegion(doc, `Criterion inputs for ${row.name}`, table));
  return details;
}

function makeRankings(doc, document, rows, result) {
  const block = section(doc, 'Ranked alternatives');
  block.append(el(doc, 'p', 'visuals-copy',
    'Scores are weighted normalized point estimates on a 0–100 scale, not probabilities. Bars show the point estimate, with a separate scenario-range track. Ranking uses full precision; displayed scores are rounded. Excluded and incomplete options are not ranked.'));
  if (!rows.length) {
    block.append(el(doc, 'p', 'visuals-copy', 'Add alternatives and criteria to begin comparing.'));
    return block;
  }
  const criteriaById = new Map(safeArray(document?.criteria).slice(0, MAX_CRITERIA).map(criterion => [criterion.id, criterion]));
  const leaders = new Set(safeArray(result?.leaders));
  const list = el(doc, 'ol', 'score-list');
  for (const { row, rank } of rankRows(rows)) {
    const card = el(doc, 'li', `score-card score-card--${row.status === 'ready' || row.status === 'excluded' ? row.status : 'incomplete'}`);
    const head = el(doc, 'div', 'score-card-head');
    const rankMarker = el(doc, 'span', 'score-rank', rank === null ? '—' : `#${rank}`);
    rankMarker.setAttribute('aria-label', rank === null ? 'Not ranked' : `Rank ${rank}`);
    const title = el(doc, 'div', 'score-title');
    title.append(el(doc, 'strong', '', row.name), el(doc, 'span', 'score-status', `${statusText(row.status)}${rank !== null && leaders.has(row.id) ? ' · Point leader' : ''}`));
    const score = el(doc, 'div', 'score-score');
    score.append(el(doc, 'strong', '', displayScore(row.score)), el(doc, 'span', '', finiteNumber(row.score) ? '/ 100' : ' score unavailable'));
    if (row.status !== 'ready' && finiteNumber(row.score)) score.append(el(doc, 'span', 'visuals-copy', ' · not eligible'));
    head.append(rankMarker, title, score);
    const coverage = rangeCoverage(document, row.id);
    card.append(head, scoreMeter(doc, row, coverage), el(doc, 'p', 'score-range', rangeDescription(row, coverage)));
    card.append(el(doc, 'p', 'score-evidence', `${displayNumber(row.evidenceCount)} / ${criteriaById.size} criteria have evidence notes (not verified).`));
    const flags = flagList(doc, row, criteriaById);
    if (flags) card.append(flags);
    const details = contributionDetails(doc, document, row);
    if (details) card.append(details);
    list.append(card);
  }
  block.append(list);
  return block;
}

/** Project the engine-supplied discrete sensitivity samples, no interpolation. */
export function sensitivitySeries(document, sensitivity) {
  const options = safeArray(document?.options).slice(0, MAX_OPTIONS);
  const points = safeArray(sensitivity?.points).slice(0, MAX_POINTS).filter(point => (
    finiteNumber(point?.weight) && point.weight >= 0 && point.weight <= 100
  ));
  const series = options.map((option, index) => ({
    id: option.id,
    name: option.name,
    color: COLORS[index],
    samples: points.map(point => ({
      weight: point.weight,
      score: clampScore(safeArray(point.scores).find(entry => entry.id === option.id)?.score),
    })),
  }));
  return { points, series };
}

function makeChart(doc, series, points) {
  const width = 600;
  const height = 252;
  const x = weight => 44 + weight * 5.38;
  const y = score => 218 - score * 1.95;
  const svg = svgEl(doc, 'svg', {
    class: 'sensitivity-chart', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img',
    'aria-label': `Discrete scenario scatter plot of ${series.length} alternatives over ${points.length} sampled weight settings. Missing and ineligible scores are omitted, not zero. Exact sampled values appear in the table below.`,
  });
  svg.append(svgEl(doc, 'title', {}, 'Sensitivity of point scores to selected criterion weight'));
  svg.append(svgEl(doc, 'rect', { x: 0, y: 0, width, height, rx: 8, fill: '#f8fbfc' }));
  for (const score of [0, 25, 50, 75, 100]) {
    const py = y(score);
    svg.append(svgEl(doc, 'line', { x1: x(0), y1: py, x2: x(100), y2: py, stroke: '#dbe5ed', 'stroke-width': 1 }));
    svg.append(svgEl(doc, 'text', { x: 34, y: py + 4, fill: '#49627c', 'font-size': 10, 'text-anchor': 'end' }, String(score)));
  }
  for (const weight of [0, 25, 50, 75, 100]) {
    const px = x(weight);
    svg.append(svgEl(doc, 'line', { x1: px, y1: y(0), x2: px, y2: y(100), stroke: '#e2ebf1', 'stroke-width': 1 }));
    svg.append(svgEl(doc, 'text', { x: px, y: 235, fill: '#49627c', 'font-size': 10, 'text-anchor': 'middle' }, `${weight}%`));
  }
  svg.append(svgEl(doc, 'text', { x: 8, y: 14, fill: '#17344d', 'font-size': 10, 'font-weight': 600 }, 'SCORE'));
  for (const entry of series) {
    for (const sample of entry.samples) {
      if (sample.score === null) continue;
      const dot = svgEl(doc, 'circle', {
        cx: x(sample.weight), cy: y(sample.score), r: 3.2, fill: entry.color,
        stroke: '#fbfdfd', 'stroke-width': 0.7,
      });
      dot.append(svgEl(doc, 'title', {}, `${entry.name}: weight ${sample.weight}%, score ${displayScore(sample.score)}`));
      svg.append(dot);
    }
  }
  return svg;
}

function makeLegend(doc, series) {
  const legend = el(doc, 'ul', 'sensitivity-legend');
  for (const entry of series) {
    const item = el(doc, 'li', 'sensitivity-key');
    const icon = svgEl(doc, 'svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true' });
    icon.append(svgEl(doc, 'circle', { cx: 6, cy: 6, r: 4.5, fill: entry.color }));
    item.append(icon, el(doc, 'span', '', entry.name));
    legend.append(item);
  }
  return legend;
}

function makeSensitivity(doc, document, sensitivity, names) {
  const block = section(doc, 'Weight sensitivity');
  block.append(el(doc, 'p', 'visuals-copy',
    'Vary the selected criterion weight on a discrete 5-percentage-point grid; other weights are rescaled proportionally. Each dot represents an evaluated scenario, not an estimated probability or an interpolated threshold.'));
  if (!sensitivity) {
    block.append(el(doc, 'p', 'visuals-copy', 'Select a criterion to inspect weight sensitivity.'));
    return block;
  }
  const { series, points } = sensitivitySeries(document, sensitivity);
  const criterion = safeArray(document?.criteria).find(candidate => candidate.id === sensitivity.criterionId);
  if (criterion) block.append(el(doc, 'strong', 'visuals-copy', `Selected criterion: ${criterion.name}`));
  if (!series.length || !points.length) {
    block.append(el(doc, 'p', 'visuals-copy', 'No comparison grid is available yet.'));
  } else {
    if (series.some(entry => entry.samples.some(sample => sample.score !== null))) {
      block.append(scrollRegion(doc, 'Sensitivity chart', makeChart(doc, series, points)), makeLegend(doc, series));
    } else {
      block.append(el(doc, 'p', 'visuals-copy', 'No comparable point scores in these scenarios. Missing or ineligible data is omitted.'));
    }
    const switches = safeArray(sensitivity.switches).filter(weight => finiteNumber(weight) && weight >= 0 && weight <= 100);
    block.append(el(doc, 'p', 'visuals-copy', switches.length
      ? `Sampled positions where the engine's leader set changes: ${switches.map(weight => `${displayNumber(weight)}%`).join(', ')}. These are grid positions, not exact crossover weights.`
      : 'No leader-set changes reported on the sampled grid.'));
    const table = el(doc, 'table', 'sensitivity-table');
    const body = tableHeader(doc, table, `${points.length} sampled weight scenarios; — = score unavailable or not eligible`, [
      'Weight', 'Point-score leader(s)', ...series.map(entry => entry.name),
    ]);
    for (const [index, point] of points.entries()) {
      const row = el(doc, 'tr');
      const heading = el(doc, 'th', '', `${displayNumber(point.weight)}%`);
      heading.setAttribute('scope', 'row');
      row.append(heading);
      const leaderIds = safeArray(point.leaders);
      row.append(el(doc, 'td', '', leaderIds.length ? leaderIds.map(id => names.get(id) || id).join(' / ') : 'No comparable leader'));
      series.forEach(entry => row.append(el(doc, 'td', '', displayScore(entry.samples[index]?.score))));
      body.append(row);
    }
    block.append(scrollRegion(doc, 'Sensitivity scenario table', table));
  }
  const notes = noteList(doc, sensitivity.notes);
  if (notes) block.append(notes);
  return block;
}

export function mountVisuals(container) {
  if (!container || !container.ownerDocument) throw new TypeError('Visuals container required.');
  const doc = container.ownerDocument;
  let destroyed = false;
  return {
    render({ doc: document, result, sensitivity } = {}) {
      if (destroyed) return;
      const rows = safeArray(result?.rows).slice(0, MAX_OPTIONS);
      const names = new Map(safeArray(document?.options).slice(0, MAX_OPTIONS).map(option => [option.id, option.name]));
      for (const row of rows) if (!names.has(row.id)) names.set(row.id, row.name);
      // Preserve disclosure and scroll state when a calculation is refreshed.
      const openIds = new Set(Array.from(container.querySelectorAll?.('.score-contributions') ?? [])
        .filter(element => element.open).map(element => element.getAttribute('data-option-id')));
      const scrolls = new Map(Array.from(container.querySelectorAll?.('.visuals-scroll') ?? [])
        .map(element => [element.getAttribute('aria-label'), [element.scrollLeft, element.scrollTop]]));
      container.replaceChildren(
        makeSummary(doc, result, names, rows),
        makeRankings(doc, document, rows, result),
        makeSensitivity(doc, document, sensitivity, names),
      );
      for (const element of Array.from(container.querySelectorAll?.('.score-contributions') ?? [])) {
        element.open = openIds.has(element.getAttribute('data-option-id'));
      }
      for (const element of Array.from(container.querySelectorAll?.('.visuals-scroll') ?? [])) {
        const offset = scrolls.get(element.getAttribute('aria-label'));
        if (offset) {
          element.scrollLeft = offset[0];
          element.scrollTop = offset[1];
        }
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      container.replaceChildren();
    },
  };
}
