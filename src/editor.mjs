// Controller-facing document editor. Forms make atomic changes, never mutate
// the controller's document, and render user data only through text/value APIs.
import { normalizeDocument, makeId } from './model.mjs';

const MAX_ITEMS = 12;
const NUMBER_BOUND = 1e9;
const blankRating = (optionId, criterionId) => ({
  optionId, criterionId, value: null, low: null, high: null, evidence: '',
});

function readNumber(input, optional, label) {
  if (input.validity?.badInput) throw new Error(`${label} must be a number.`);
  const raw = String(input.value).trim();
  if (!raw) {
    if (optional) return null;
    throw new Error(`${label} is required.`);
  }
  // Let model validation enforce the criterion's bounds and integer-free
  // finite numeric values. Empty or invalid input is never interpreted as 0.
  // Match decimal/scientific notation; reject hexadecimal and nonfinite data.
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    throw new Error(`${label} must be a finite decimal number.`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${label} must be a finite number.`);
  // JavaScript rounds nonzero subnormal inputs below its representable range
  // to zero. Do not turn an entered nonzero rating or weight into an exact 0.
  if (value === 0 && /[1-9]/.test(raw.split(/[eE]/, 1)[0])) {
    throw new Error(`${label} is too small to represent without becoming zero.`);
  }
  return value;
}

function modelError(error) {
  return typeof error?.message === 'string' ? error.message.slice(0, 220) : 'Edit rejected.';
}

export function mountEditor(container, { onChange = () => {} } = {}) {
  const doc = container.ownerDocument;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else node.setAttribute(key, String(value));
    }
    for (const item of children) {
      node.append(typeof item === 'string' ? doc.createTextNode(item) : item);
    }
    return node;
  };
  const outer = el('div', { class: 'decision-editor' });
  const notice = el('p', { class: 'editor-help', role: 'status', 'aria-live': 'polite' });
  const content = el('div');
  outer.append(notice, content);
  container.replaceChildren(outer);

  let current = null;
  let disposed = false;
  let fields = new Map();
  let details = new Map();
  let matrixScroll = null;

  function say(message) {
    if (notice.textContent !== message) notice.textContent = message;
  }

  function button(label, focusKey, handler, css = '', ariaLabel = label) {
    const b = el('button', { type: 'button', class: `button ${css}`, text: label,
      'data-focus-key': focusKey, 'aria-label': ariaLabel });
    b.addEventListener('click', () => { if (!disposed) handler(); });
    return b;
  }

  function field(label, tag, value, scope, key, attrs = {}, choices = null) {
    const input = el(tag, { ...attrs, 'data-focus-key': key });
    if (choices) {
      for (const [id, name] of choices) input.append(el('option', { value: id, text: name }));
    }
    input.value = value === null || value === undefined ? '' : String(value);
    fields.set(key, { scope, input, initial: input.value });
    return { input, label: el('label', { class: 'editor-field' }, el('span', { text: label }), input) };
  }

  function textField(label, value, scope, fieldKey, length, multiline = false) {
    return field(label, multiline ? 'textarea' : 'input', value, scope, fieldKey,
      multiline ? { maxlength: length, rows: 3 } : { type: 'text', maxlength: length });
  }

  function numberField(label, value, scope, key, min, max) {
    return field(label, 'input', value, scope, key, {
      type: 'number', step: 'any', min, max, inputmode: 'decimal',
    });
  }

  function expandable(key, label, css, ...children) {
    const box = el('details', { class: css, 'data-focus-key': key });
    box.append(el('summary', { text: label, 'data-focus-key': `${key}:summary` }), ...children);
    details.set(key, box);
    return box;
  }

  function capture(excludeScope) {
    const draft = [];
    for (const [key, item] of fields) {
      if (item.scope !== excludeScope && item.input.value !== item.initial) {
        draft.push([key, item.initial, item.input.value]);
      }
    }
    return {
      focus: outer.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-focus-key') : null,
      draft,
      open: [...details.entries()].filter(([, node]) => node.open).map(([key]) => key),
      scroll: matrixScroll ? { x: matrixScroll.scrollLeft, y: matrixScroll.scrollTop } : null,
    };
  }

  function restore(ui, desiredFocus = null) {
    if (ui) {
      for (const key of ui.open) {
        const node = details.get(key);
        if (node) node.open = true;
      }
      // Preserve drafts in other forms on a successful local commit if their
      // committed corresponding field was unchanged. Explicit external renders
      // (preset/import/reset) discard these drafts instead.
      for (const [key, initial, value] of ui.draft) {
        const item = fields.get(key);
        if (item && item.initial === initial) item.input.value = value;
      }
      if (matrixScroll && ui.scroll) {
        matrixScroll.scrollLeft = ui.scroll.x;
        matrixScroll.scrollTop = ui.scroll.y;
      }
    }
    const key = desiredFocus ?? ui?.focus;
    if (!key) return;
    const target = Array.from(outer.querySelectorAll('[data-focus-key]'))
      .find((n) => n.getAttribute('data-focus-key') === key);
    if (!target) return;
    // Explicit add actions can focus an input in a newly created closed card.
    for (let n = target.parentElement; n && n !== outer; n = n.parentElement) {
      if (n.tagName === 'DETAILS') n.open = true;
    }
    try { target.focus({ preventScroll: !desiredFocus }); } catch { /* Nonfocusable target. */ }
  }

  function commit(change, scope, message, errorTarget, desiredFocus = null) {
    if (disposed || !current) return;
    // Browser number inputs can hold malformed text while exposing an empty
    // .value. That native draft is not reconstructible from JavaScript, so
    // do not rebuild another form and silently lose it.
    for (const item of fields.values()) {
      if (item.scope !== scope && item.input.validity?.badInput) {
        const reason = 'Correct the invalid numeric draft in another form before applying this edit.';
        if (errorTarget) {
          errorTarget.hidden = false;
          errorTarget.textContent = reason;
        }
        say(reason);
        try { item.input.focus({ preventScroll: false }); } catch { /* No DOM focus available. */ }
        return;
      }
    }
    let next;
    try {
      const candidate = normalizeDocument(current);
      change(candidate);
      next = normalizeDocument(candidate);
    } catch (error) {
      const reason = modelError(error);
      if (errorTarget) {
        errorTarget.hidden = false;
        errorTarget.textContent = reason;
      }
      say(`Edit not applied. ${reason}`);
      return;
    }
    const ui = capture(scope);
    // Give the parent an independent normalized copy. Parent must accept the
    // successful whole-document update before replacing this editor snapshot.
    try { onChange(normalizeDocument(next)); } catch {
      if (errorTarget) {
        errorTarget.hidden = false;
        errorTarget.textContent = 'Could not apply this edit.';
      }
      say('Could not apply this edit; the last valid decision is retained.');
      return;
    }
    current = next;
    rebuild(ui, desiredFocus);
    say(message);
  }

  function form(scope, applyLabel, ariaLabel, inputNodes, submit, message, css = 'editor-form') {
    const error = el('p', { class: 'editor-error', role: 'alert', hidden: '' });
    const action = el('button', { class: 'button primary', type: 'submit', text: applyLabel,
      'aria-label': ariaLabel, 'data-focus-key': `${scope}:apply` });
    if (css === 'rating-form') action.className += ' rating-submit';
    const node = el('form', { class: css, novalidate: '', 'aria-label': ariaLabel },
      ...inputNodes, el('div', { class: 'editor-actions' }, action), error);
    node.addEventListener('submit', (event) => {
      event.preventDefault();
      if (disposed) return;
      commit(submit, scope, message, error);
    });
    return node;
  }

  function header(title, sub, action) {
    const block = el('div', { class: 'editor-section-header' }, el('div', {},
      el('h3', { text: title }), el('p', { class: 'editor-help', text: sub })));
    if (action) block.append(action);
    return block;
  }

  function rebuild(ui = null, focus = null) {
    if (disposed || !current) return;
    fields = new Map();
    details = new Map();
    matrixScroll = null;
    const fragment = doc.createDocumentFragment();
    const metaTitle = textField('Decision title', current.title, 'decision', 'decision:title', 100);
    const context = textField('Context and assumptions', current.context, 'decision', 'decision:context', 1000, true);
    fragment.append(el('section', { class: 'editor-section' },
      header('Decision brief', 'What are you comparing, and why?'),
      form('decision', 'Apply brief', 'Apply decision title and context',
        [metaTitle.label, context.label], (candidate) => {
          candidate.title = metaTitle.input.value;
          candidate.context = context.input.value;
        }, 'Decision brief updated.')));

    const addCriterion = button('Add criterion', 'add:criterion', () => {
      if (current.criteria.length >= MAX_ITEMS) return;
      const id = makeId('criterion', current.criteria);
      commit((candidate) => {
        candidate.criteria.push({
          id, name: `Criterion ${candidate.criteria.length + 1}`, direction: 'benefit',
          weight: 1, min: 0, max: 100, threshold: null, unit: '',
        });
        candidate.ratings.push(...candidate.options.map((o) => blankRating(o.id, id)));
      }, 'add:criterion', 'Criterion added. Complete its scale and ratings.', null, `criterion:${id}:name`);
    }, 'primary');
    addCriterion.disabled = current.criteria.length >= MAX_ITEMS;
    const criteriaList = el('div', { class: 'editor-list' });
    for (const c of current.criteria) {
      const s = `criterion:${c.id}`;
      const name = textField('Criterion name', c.name, s, `${s}:name`, 80);
      const direction = field('Preference', 'select', c.direction, s, `${s}:direction`, {},
        [['benefit', 'Higher is better'], ['cost', 'Lower is better']]);
      const weight = numberField('Relative weight', c.weight, s, `${s}:weight`, 0, 100);
      const min = numberField('Minimum', c.min, s, `${s}:min`, -NUMBER_BOUND, NUMBER_BOUND);
      const max = numberField('Maximum', c.max, s, `${s}:max`, -NUMBER_BOUND, NUMBER_BOUND);
      const threshold = numberField('Required threshold (optional)', c.threshold, s, `${s}:threshold`, -NUMBER_BOUND, NUMBER_BOUND);
      const unit = textField('Unit (optional)', c.unit, s, `${s}:unit`, 24);
      const editor = form(s, 'Apply criterion', `Apply criterion ${c.name}`, [
        el('div', { class: 'editor-grid' }, name.label, direction.label, weight.label,
          min.label, max.label, threshold.label, unit.label),
        el('p', { class: 'editor-help', text: 'Bounds must contain existing entered ratings. Clear or adjust those ratings before narrowing the range.' }),
      ], (candidate) => {
        const target = candidate.criteria.find((x) => x.id === c.id);
        Object.assign(target, {
          name: name.input.value, direction: direction.input.value,
          weight: readNumber(weight.input, false, 'Weight'),
          min: readNumber(min.input, false, 'Minimum'),
          max: readNumber(max.input, false, 'Maximum'),
          threshold: readNumber(threshold.input, true, 'Threshold'),
          unit: unit.input.value,
        });
      }, 'Criterion updated.');
      const remove = button('Remove criterion', `${s}:remove`, () => {
        commit((candidate) => {
          candidate.criteria = candidate.criteria.filter((x) => x.id !== c.id);
          candidate.ratings = candidate.ratings.filter((r) => r.criterionId !== c.id);
        }, s, 'Criterion and its ratings removed.', null, 'add:criterion');
      }, 'danger', `Remove criterion ${c.name || c.id} and its ratings`);
      criteriaList.append(expandable(`${s}:card`, `${c.name || c.id} · ${c.direction === 'benefit' ? 'higher' : 'lower'} better · weight ${c.weight}`,
        'editor-card', editor, el('div', { class: 'editor-actions' }, remove)));
    }
    if (!current.criteria.length) criteriaList.append(el('p', { class: 'editor-help', text: 'No criteria yet. Add the first one to define a scale.' }));
    fragment.append(el('section', { class: 'editor-section' },
      header('Criteria', `${current.criteria.length}/12 criteria · relative weights, scales, optional thresholds`, addCriterion),
      criteriaList));

    const addOption = button('Add option', 'add:option', () => {
      if (current.options.length >= MAX_ITEMS) return;
      const id = makeId('option', current.options);
      commit((candidate) => {
        candidate.options.push({ id, name: `Option ${candidate.options.length + 1}`, note: '' });
        candidate.ratings.push(...candidate.criteria.map((c) => blankRating(id, c.id)));
      }, 'add:option', 'Option added. Enter its ratings in the matrix.', null, `option:${id}:name`);
    }, 'primary');
    addOption.disabled = current.options.length >= MAX_ITEMS;
    const optionsList = el('div', { class: 'editor-list' });
    for (const o of current.options) {
      const s = `option:${o.id}`;
      const name = textField('Option name', o.name, s, `${s}:name`, 80);
      const note = textField('Option note', o.note, s, `${s}:note`, 1000, true);
      const editor = form(s, 'Apply option', `Apply option ${o.name}`, [name.label, note.label], (candidate) => {
        const target = candidate.options.find((x) => x.id === o.id);
        Object.assign(target, { name: name.input.value, note: note.input.value });
      }, 'Option updated.');
      const remove = button('Remove option', `${s}:remove`, () => {
        commit((candidate) => {
          candidate.options = candidate.options.filter((x) => x.id !== o.id);
          candidate.ratings = candidate.ratings.filter((r) => r.optionId !== o.id);
        }, s, 'Option and its ratings removed.', null, 'add:option');
      }, 'danger', `Remove option ${o.name || o.id} and its ratings`);
      optionsList.append(expandable(`${s}:card`, o.name || o.id, 'editor-card',
        editor, el('div', { class: 'editor-actions' }, remove)));
    }
    if (!current.options.length) optionsList.append(el('p', { class: 'editor-help', text: 'No options yet. Add alternatives to compare.' }));
    fragment.append(el('section', { class: 'editor-section' },
      header('Options', `${current.options.length}/12 alternatives · notes and descriptions`, addOption),
      optionsList));

    const matrix = el('section', { class: 'editor-section' },
      header('Rating matrix', 'Apply each cell to commit its point, optional interval and evidence together.'));
    if (!current.options.length || !current.criteria.length) {
      matrix.append(el('p', { class: 'editor-help', text: 'Add at least one option and criterion to begin rating.' }));
    } else {
      const table = el('table', { class: 'rating-matrix' });
      table.append(el('caption', { text: 'Point = best estimate. Leave point blank for unknown; leave both bounds blank for point-only. Enter both bounds for an explicit uncertainty interval.' }));
      const head = el('tr', {}, el('th', { scope: 'col', text: 'Option' }));
      for (const c of current.criteria) {
        const unit = c.unit ? ` ${c.unit}` : '';
        head.append(el('th', { scope: 'col' }, el('strong', { text: c.name || c.id }),
          el('p', { class: 'editor-help', text: `${c.min}–${c.max}${unit} · ${c.direction === 'benefit' ? 'higher' : 'lower'} better` }),
          el('p', { class: 'editor-help', text: c.threshold === null ? `Weight ${c.weight} · no threshold`
            : `Weight ${c.weight} · ${c.direction === 'benefit' ? '≥' : '≤'} ${c.threshold}${unit}` })));
      }
      table.append(el('thead', {}, head));
      const tbody = el('tbody');
      const ratings = new Map(current.ratings.map((r) => [`${r.optionId}:${r.criterionId}`, r]));
      for (const o of current.options) {
        const tr = el('tr', {}, el('th', { scope: 'row', text: o.name || o.id }));
        for (const c of current.criteria) {
          const r = ratings.get(`${o.id}:${c.id}`);
          const s = `rating:${o.id}:${c.id}`;
          const value = numberField('Point', r.value, s, `${s}:value`, c.min, c.max);
          const low = numberField('Lower', r.low, s, `${s}:low`, c.min, c.max);
          const high = numberField('Upper', r.high, s, `${s}:high`, c.min, c.max);
          const evidence = textField('Evidence or assumptions', r.evidence, s, `${s}:evidence`, 1000, true);
          for (const [entry, label] of [[value, 'Point'], [low, 'Lower bound'], [high, 'Upper bound'], [evidence, 'Evidence or assumptions']]) {
            // A named form and visible labels give context visually; full
            // accessible names also distinguish cells during keyboard focus.
            entry.input.setAttribute('aria-label', `${label} for ${o.name || o.id}, ${c.name || c.id}`);
          }
          const valueType = r.value === null ? 'Unknown' : r.low === null ? 'Point only' : 'Explicit range';
          const editor = form(s, 'Apply rating', `Apply rating for ${o.name}, ${c.name}`, [
            el('p', { class: 'rating-status', text: valueType }),
            el('div', { class: 'rating-fields' }, value.label, low.label, high.label),
            expandable(`${s}:evidence-card`, r.evidence ? 'Edit evidence' : 'Add evidence',
              'rating-evidence', evidence.label),
          ], (candidate) => {
            const target = candidate.ratings.find((x) => x.optionId === o.id && x.criterionId === c.id);
            target.value = readNumber(value.input, true, 'Point');
            target.low = readNumber(low.input, true, 'Lower bound');
            target.high = readNumber(high.input, true, 'Upper bound');
            target.evidence = evidence.input.value;
          }, 'Rating updated.', 'rating-form');
          tr.append(el('td', {}, editor));
        }
        tbody.append(tr);
      }
      table.append(tbody);
      matrixScroll = el('div', { class: 'matrix-scroll', tabindex: '0', role: 'region',
        'aria-label': 'Editable rating matrix; scroll to see all criteria', 'data-focus-key': 'matrix:scroll' }, table);
      matrix.append(matrixScroll);
    }
    fragment.append(matrix);
    content.replaceChildren(fragment);
    restore(ui, focus);
  }

  return {
    render(input) {
      if (disposed) return;
      try {
        const next = normalizeDocument(input);
        current = next;
        rebuild();
        say('Ready. Apply a form to commit edits.');
      } catch (error) {
        say(`Document not loaded. ${modelError(error)}`);
      }
    },
    hasPendingEdits() {
      if (disposed || !current) return false;
      for (const { input, initial } of fields.values()) {
        // Number controls may expose an empty value for malformed text; their
        // badInput flag still represents an uncommitted user edit.
        if (input.value !== initial || input.validity?.badInput) return true;
      }
      return false;
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      current = null;
      fields.clear();
      details.clear();
      outer.remove();
      matrixScroll = null;
    },
  };
}
