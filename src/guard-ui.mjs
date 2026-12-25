// Local regression guard view. The immutable, reviewed baseline is separately
// created or imported by explicit user action; candidate edits never replace it.
import { normalizeDocument } from './model.mjs';
import { evaluate } from './engine.mjs';
import { createBaseline, checkDecision, parseBaseline, stringifyBaseline } from './guard.mjs';

const MAX_BASELINE_BYTES = 256 * 1024;
const scoreText = (n) => Number.isFinite(n) ? n.toFixed(2) : 'Unavailable';

function readMargin(input) {
  const raw = String(input.value).trim();
  if (input.validity?.badInput || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    throw new Error('Enter a minimum margin from 0 to 100 score points.');
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100 ||
      (value === 0 && /[1-9]/.test(raw.split(/[eE]/, 1)[0]))) {
    throw new Error('Enter a representable minimum margin from 0 to 100 score points.');
  }
  return value;
}

export function mountGuard(container, {
  onDownload = () => {}, canUse = () => true, onStatus = () => {},
} = {}) {
  const doc = container.ownerDocument;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else node.setAttribute(key, String(value));
    }
    for (const item of children) node.append(typeof item === 'string' ? doc.createTextNode(item) : item);
    return node;
  };
  const outer = el('div', { class: 'decision-guard' });
  const status = el('p', { class: 'guard-status', role: 'status', 'aria-live': 'polite',
    text: 'Create or import a reviewed baseline to start.' });
  const reportHost = el('div', { class: 'guard-report', role: 'region', 'aria-label': 'Regression guard checks' });
  const selected = el('select', { 'aria-label': 'Selected option for baseline' });
  const margin = el('input', { type: 'number', min: '0', max: '100', step: 'any', inputmode: 'decimal',
    'aria-label': 'Minimum point-score margin' });
  margin.value = '0';
  const robust = el('input', { type: 'checkbox' });
  const evidence = el('input', { type: 'checkbox' });
  const field = (label, input) => el('label', { class: 'guard-field' }, el('span', { text: label }), input);
  const toggles = el('div', { class: 'guard-toggles' },
    el('label', {}, robust, el('span', { text: 'Require robust leader under explicit ranges' })),
    el('label', {}, evidence, el('span', { text: 'Require evidence notes for selected active inputs' })),
  );
  const button = (text, click, css = '') => {
    const b = el('button', { type: 'button', class: `button ${css}`, text });
    b.addEventListener('click', () => { if (!disposed) click(); });
    return b;
  };
  const create = el('button', { type: 'submit', class: 'button primary', text: 'Create baseline' });
  const policy = el('form', { class: 'guard-policy', novalidate: '', 'aria-label': 'Baseline policy' },
    field('Selected option', selected), field('Minimum point margin (0–100)', margin), toggles,
    el('p', { class: 'guard-help', text: 'The baseline must itself pass the selected policy. Evidence-note checks confirm entered text only, not its accuracy.' }),
    el('div', { class: 'guard-actions' }, create));
  const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: '',
    'aria-label': 'Import baseline JSON file' });
  const importButton = button('Import baseline', () => {
    if (baseline || importing || !allowUse()) return;
    fileInput.click();
  });
  const exportButton = button('Export baseline', exportBaseline);
  const checkButton = button('Check current decision', () => {
    if (!baseline || !current || !allowUse()) return;
    const report = refreshReport();
    if (report) say('Checked committed decision: ' + (report.verdict === 'pass' ? 'PASS.' : 'REVIEW.'));
  }, 'primary');
  const exportReportButton = button('Export guard report', exportGuardReport);
  const clearButton = button('Clear baseline', () => {
    if (!baseline && !importing) return;
    importGeneration++;
    importing = false;
    baseline = null;
    explicitSelection = false;
    updateControls();
    refreshReport();
    say('Baseline cleared from memory. The current decision was not changed.');
  }, 'danger');
  const controls = el('div', { class: 'guard-controls' },
    el('h3', { text: 'Reviewed decision baseline' }),
    el('p', { class: 'guard-help', text: 'Create a baseline once you have reviewed the committed decision, or import a previously exported baseline JSON. It remains in this page only until cleared or reloaded. Imported baselines are validated against their policy, not authenticated or signed.' }),
    policy, fileInput,
    el('div', { class: 'guard-actions' }, importButton, exportButton),
    el('div', { class: 'guard-actions' }, checkButton, exportReportButton, clearButton),
    el('p', { class: 'guard-help', text: 'Only committed inputs are checked. Apply or discard pending form edits before using guard actions. A pass is not an automatic approval. Export your loaded baseline before clearing it if you need to retain it.' }));
  outer.append(el('div', { class: 'guard-layout' }, controls, reportHost), status);
  container.replaceChildren(outer);

  let disposed = false;
  let current = null;
  let baseline = null;
  let explicitSelection = false;
  let importing = false;
  let importGeneration = 0;

  function say(message) {
    if (disposed) return;
    if (status.textContent !== message) status.textContent = message;
    try { onStatus(message); } catch { /* Optional status channel must not break guard. */ }
  }
  function allowUse() {
    try {
      if (canUse()) return true;
    } catch { /* Fail closed. */ }
    say('Unapplied edits exist. Apply or discard them before using the guard.');
    return false;
  }

  function namesOf(document, id) {
    if (!id) return 'None';
    const option = document?.options.find((x) => x.id === id);
    return option?.name || id;
  }

  function defaultLeader() {
    if (!current) return '';
    try {
      const result = evaluate(current);
      const ready = result.rows.filter((r) => r.status === 'ready' && Number.isFinite(r.score));
      const complete = result.weightTotal > 0 && ready.length >= 2 &&
        !result.rows.some((r) => r.status === 'incomplete' || r.missing.length || r.uncertain.length);
      if (complete && result.leaders.length === 1 && ready.some((r) => r.id === result.leaders[0])) {
        return result.leaders[0];
      }
    } catch { /* No eligible leader can be inferred. */ }
    return '';
  }

  function updateControls() {
    if (disposed) return;
    const previous = selected.value;
    const options = current?.options || [];
    let desired = options.map((o) => [o.id, o.name || o.id]);
    let chosen = '';
    if (baseline) {
      chosen = baseline.policy.selectedId;
      // Locked controls describe the actual baseline policy, not a renamed
      // or replaced candidate's option labels.
      desired = baseline.decision.options.map((o) => [
        o.id, (o.name || o.id) + (o.id === chosen && !options.some((x) => x.id === chosen) ? ' (absent in candidate)' : ''),
      ]);
      margin.value = String(baseline.policy.minMargin);
      robust.checked = baseline.policy.requireRobust;
      evidence.checked = baseline.policy.requireEvidenceNotes;
    } else if (explicitSelection && (!previous || options.some((o) => o.id === previous))) {
      chosen = previous;
    } else {
      explicitSelection = false;
      chosen = defaultLeader();
    }
    const rows = [['', 'Choose the expected leader'], ...desired];
    // Avoid replacing a focused select when its option list is unchanged.
    const existing = Array.from(selected.options || selected.children || [])
      .map((o) => [o.value, o.textContent]);
    if (JSON.stringify(existing) !== JSON.stringify(rows)) {
      selected.replaceChildren(...rows.map(([value, label]) => el('option', { value, text: label })));
    }
    selected.value = chosen;
    const locked = !!baseline || importing;
    selected.disabled = locked || !current;
    margin.disabled = locked || !current;
    robust.disabled = locked || !current;
    evidence.disabled = locked || !current;
    create.disabled = locked || !current;
    importButton.disabled = !!baseline || importing;
    fileInput.disabled = !!baseline || importing;
    exportButton.disabled = !baseline;
    checkButton.disabled = !baseline || !current;
    exportReportButton.disabled = !baseline || !current;
    clearButton.disabled = !baseline && !importing;
  }

  function summaryCard(label, document, summary) {
    const selectedName = namesOf(document, summary.selectedId);
    const leaders = summary.leaders.map((id) => namesOf(document, id)).join(' / ') || 'None';
    return el('section', { class: 'guard-summary-card' }, el('h4', { text: label }),
      el('p', { text: `Expected option: ${selectedName}` }),
      el('strong', { text: scoreText(summary.score) }),
      el('p', { class: 'guard-help', text: `Point leaders: ${leaders}` }),
      el('p', { class: 'guard-help', text: `Robust leader: ${namesOf(document, summary.robustLeader)}` }));
  }

  function renderReport(report) {
    if (!baseline) {
      reportHost.replaceChildren(el('div', { class: 'guard-verdict guard-review' },
        el('h3', { text: 'No baseline loaded' }),
        el('p', { text: 'Explicitly create or import a baseline to compare the committed decision.' })));
      return;
    }
    if (!report) {
      reportHost.replaceChildren(el('div', { class: 'guard-verdict guard-review' },
        el('h3', { text: 'REVIEW · check unavailable' }),
        el('p', { text: 'The baseline is retained, but the committed candidate cannot currently be checked.' })));
      return;
    }
    const passed = report.verdict === 'pass';
    const banner = el('div', { class: `guard-verdict ${passed ? 'guard-pass' : 'guard-review'}` },
      el('p', { class: 'guard-check-status', text: 'DECISION REGRESSION GUARD' }),
      el('h3', { text: passed ? 'PASS · policy holds' : 'REVIEW · policy needs attention' }),
      el('p', { text: 'Compared with the explicitly loaded baseline using committed inputs. This is not an automatic approval.' }));
    const summary = el('div', { class: 'guard-summary' },
      summaryCard('Baseline', baseline.decision, report.baseline),
      summaryCard('Candidate', current, report.candidate));
    const checks = el('ul', { class: 'guard-checks', 'aria-label': 'Policy check details' });
    for (const check of report.checks) {
      checks.append(el('li', { class: `guard-check ${check.status === 'pass' ? 'guard-pass' : 'guard-review'}` },
        el('div', {}, el('strong', { text: check.code }),
          el('span', { class: 'guard-check-status', text: check.status.toUpperCase() })),
        el('p', { class: 'guard-check-detail', text: check.detail })));
    }
    const changes = el('section', { class: 'guard-change-list' },
      el('h4', { text: `Changed rating cells (${report.changes.length})` }),
      el('p', { class: 'guard-help', text: 'Field identifiers only; the report does not include changed raw values or evidence text.' }));
    if (!report.changes.length) changes.append(el('p', { text: 'No rating-cell changes.' }));
    else {
      const table = el('table', { class: 'guard-changes' },
        el('caption', { text: 'Rating cells that differ from the baseline' }),
        el('thead', {}, el('tr', {}, ...['Option ID', 'Criterion ID', 'Changed fields'].map((label) => el('th', { scope: 'col', text: label })))));
      const body = el('tbody');
      for (const change of report.changes) {
        body.append(el('tr', {},
          el('th', { scope: 'row', text: change.optionId }),
          el('td', { text: change.criterionId }),
          el('td', { text: change.fields.join(', ') })));
      }
      table.append(body);
      changes.append(el('div', { class: 'guard-changes-scroll', tabindex: '0', role: 'region',
        'aria-label': 'Changed rating cells; scroll to see all fields' }, table));
    }
    reportHost.replaceChildren(banner, summary, el('h4', { text: 'Policy checks' }), checks, changes);
  }

  function refreshReport() {
    let report = null;
    if (baseline && current) {
      try { report = checkDecision(baseline, current); }
      catch { /* Do not display raw exception data. */ }
    }
    renderReport(report);
    // Do not export any stale or partial report if the current check failed.
    exportReportButton.disabled = !report;
    return report;
  }

  selected.addEventListener('change', () => { explicitSelection = true; });
  policy.addEventListener('submit', (event) => {
    event.preventDefault();
    if (disposed || baseline || importing || !current || !allowUse()) return;
    let minMargin;
    try { minMargin = readMargin(margin); }
    catch (error) { say(error.message); return; }
    if (!selected.value || !current.options.some((o) => o.id === selected.value)) {
      say('Select an expected leader before creating the baseline.');
      return;
    }
    try {
      const newBaseline = createBaseline(current, {
        selectedId: selected.value, minMargin,
        requireRobust: robust.checked, requireEvidenceNotes: evidence.checked,
      });
      baseline = newBaseline;
      updateControls();
      refreshReport();
      say('Baseline created explicitly from the committed decision. Export it to retain it.');
    } catch {
      say('Baseline not created: the committed decision must pass every selected policy check. Resolve incomplete or uncertain inputs, leader, margin, and any required robustness or evidence checks before creating it.');
    }
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file || disposed || baseline || importing || !allowUse()) return;
    const token = ++importGeneration;
    importing = true;
    updateControls();
    say('Reading baseline JSON locally…');
    try {
      if (!Number.isInteger(file.size) || file.size < 0 || file.size > MAX_BASELINE_BYTES) throw new Error('Invalid file size.');
      const buffer = await file.arrayBuffer();
      if (disposed || token !== importGeneration || !importing || baseline) return;
      if (buffer.byteLength > MAX_BASELINE_BYTES) throw new Error('Invalid file size.');
      const parsed = parseBaseline(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
      if (!allowUse()) return;
      baseline = parsed;
      say('Policy-passing baseline loaded locally. Provenance is not independently verified; the current decision was not changed.');
    } catch {
      if (!disposed && token === importGeneration) say('Baseline import rejected. Use a valid, policy-passing baseline JSON of at most 256 KiB.');
    } finally {
      if (!disposed && token === importGeneration) {
        importing = false;
        updateControls();
        refreshReport();
      }
    }
  });

  function exportBaseline() {
    if (!baseline || !allowUse()) return;
    try {
      onDownload(stringifyBaseline(baseline), 'decision-baseline.json', 'application/json');
      say('Baseline JSON prepared locally. It contains your decision and assumptions; review before sharing.');
    } catch { say('Baseline export could not be prepared.'); }
  }

  function exportGuardReport() {
    if (!baseline || !current || !allowUse()) return;
    const report = refreshReport();
    if (!report) {
      say('Guard report unavailable; no report exported.');
      return;
    }
    try {
      onDownload(JSON.stringify(report, null, 2), 'decision-guard-report.json', 'application/json');
      say('Guard report JSON prepared locally from the current committed decision.');
    } catch { say('Guard report export could not be prepared.'); }
  }

  updateControls();
  refreshReport();
  return {
    render(input) {
      if (disposed) return;
      try { current = normalizeDocument(input); }
      catch {
        current = null;
        say('The committed decision is invalid. Guard check unavailable; baseline retained.');
      }
      updateControls();
      refreshReport();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      importGeneration++;
      importing = false;
      current = null;
      baseline = null;
      outer.remove();
    },
  };
}
