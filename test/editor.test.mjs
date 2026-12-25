import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mountEditor } from '../src/editor.mjs';
import { normalizeDocument } from '../src/model.mjs';

// Lightweight DOM contract fake. This checks DOM API use and event behavior,
// not real browser layout, keyboard tab order or visual accessibility.
class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.listeners = new Map();
    this._text = '';
    this.value = '';
    this.open = false;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.disabled = false;
    this.validity = { badInput: false };
  }
  setAttribute(key, value) {
    this.attrs.set(key, String(value));
    if (key === 'hidden') this.hidden = true;
  }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  get textContent() { return this._text + this.children.map((n) => n.textContent).join(''); }
  set textContent(text) { this._text = String(text); this.children = []; }
  set innerHTML(_) { throw new Error('Unsafe DOM operation'); }
  append(...items) {
    for (const item of items) {
      if (item.tagName === '#FRAGMENT') this.append(...item.children);
      else { item.parentElement = this; this.children.push(item); }
    }
  }
  replaceChildren(...items) {
    for (const c of this.children) c.parentElement = null;
    this.children = [];
    this._text = '';
    this.append(...items);
  }
  contains(other) { return this === other || this.children.some((c) => c.contains(other)); }
  querySelectorAll(selector) {
    assert.equal(selector, '[data-focus-key]');
    const own = this.attrs.has('data-focus-key') ? [this] : [];
    return own.concat(this.children.flatMap((c) => c.querySelectorAll(selector)));
  }
  addEventListener(type, fn) { this.listeners.set(type, [...this.listeners.get(type) || [], fn]); }
  emit(type) {
    const e = { type, preventDefault() { this.defaultPrevented = true; } };
    for (const fn of this.listeners.get(type) || []) fn(e);
    return e;
  }
  focus() { this.ownerDocument.activeElement = this; }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }
}
function harness(onChange) {
  const doc = {
    activeElement: null,
    createElement: (tag) => new Element(doc, tag),
    createDocumentFragment: () => new Element(doc, '#fragment'),
    createTextNode: (text) => { const element = new Element(doc, '#text'); element.textContent = text; return element; },
  };
  const host = new Element(doc, 'article');
  const commits = [];
  const editor = mountEditor(host, { onChange: onChange ?? ((next) => commits.push(next)) });
  const part = (key) => host.querySelectorAll('[data-focus-key]').find((n) => n.getAttribute('data-focus-key') === key);
  const apply = (scope) => {
    let form = part(`${scope}:apply`);
    while (form && form.tagName !== 'FORM') form = form.parentElement;
    assert.ok(form);
    assert.equal(form.emit('submit').defaultPrevented, true);
  };
  const walk = (node) => [node, ...node.children.flatMap(walk)];
  return { doc, host, commits, editor, part, apply, walk };
}
const fixture = () => ({
  version: 1, title: 'Choice', context: 'Fictional test',
  criteria: [{ id: 'c', name: 'Time', direction: 'cost', weight: 20, min: 0, max: 100, threshold: 80, unit: 'ms' }],
  options: [{ id: 'o', name: 'Plan', note: '' }],
  ratings: [{ optionId: 'o', criterionId: 'c', value: 40, low: null, high: null, evidence: '' }],
});

test('Editor renders user text safely and does not mutate source during a valid commit', () => {
  const h = harness();
  const data = fixture();
  data.criteria[0].name = '<img src=x onerror="no">';
  h.editor.render(data);
  assert.match(h.host.textContent, /<img src=x onerror="no">/);
  assert.ok(!h.walk(h.host).some((n) => n.tagName === 'IMG'));
  h.part('decision:title').value = 'Updated';
  h.part('decision:title').focus();
  h.apply('decision');
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0].title, 'Updated');
  assert.equal(data.title, 'Choice');
  assert.equal(h.doc.activeElement, h.part('decision:title'));
  assert.deepEqual(normalizeDocument(h.commits[0]), h.commits[0]);
});
test('Criterion bounds, range, threshold and weight commit atomically', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('criterion:c:min').value = '20';
  h.part('criterion:c:max').value = '90';
  h.part('criterion:c:threshold').value = '85';
  h.part('criterion:c:weight').value = '25.5';
  h.apply('criterion:c');
  assert.equal(h.commits.length, 1);
  const c = h.commits[0].criteria[0];
  assert.deepEqual([c.min, c.max, c.threshold, c.weight], [20, 90, 85, 25.5]);
});
test('Invalid bounds preserve model, user draft, and show local validation error', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('criterion:c:min').value = '70';
  h.part('criterion:c:max').value = '60';
  h.apply('criterion:c');
  assert.equal(h.commits.length, 0);
  assert.equal(h.part('criterion:c:min').value, '70');
  assert.match(h.host.textContent, /Edit not applied/);
  assert.ok(h.walk(h.host).some((n) => n.attrs.get('role') === 'alert' && !n.hidden && /minimum/.test(n.textContent)));
  h.part('criterion:c:min').value = '10';
  h.part('criterion:c:max').value = '100';
  h.apply('criterion:c');
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0].criteria[0].min, 10);
});
test('A rating accepts a jointly entered range and evidence; partial range cannot commit', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('rating:o:c:value').value = '50';
  h.part('rating:o:c:low').value = '45';
  h.apply('rating:o:c');
  assert.equal(h.commits.length, 0);
  assert.match(h.host.textContent, /both bounds/);
  h.part('rating:o:c:high').value = '55';
  h.part('rating:o:c:evidence').value = '<script>text only</script>';
  h.apply('rating:o:c');
  assert.equal(h.commits.length, 1);
  assert.deepEqual(h.commits[0].ratings[0], {
    optionId: 'o', criterionId: 'c', value: 50, low: 45, high: 55, evidence: '<script>text only</script>',
  });
  assert.ok(!h.walk(h.host).some((n) => n.tagName === 'SCRIPT'));
  assert.match(h.host.textContent, /Explicit range/);
});
test('Blank means unknown, numeric zero remains zero, invalid number never becomes null', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('rating:o:c:value').value = '0';
  h.apply('rating:o:c');
  assert.equal(h.commits[0].ratings[0].value, 0);
  h.part('rating:o:c:value').value = '';
  h.part('rating:o:c:value').validity.badInput = true;
  h.apply('rating:o:c');
  assert.equal(h.commits.length, 1);
  h.part('rating:o:c:value').validity.badInput = false;
  h.apply('rating:o:c');
  assert.equal(h.commits[1].ratings[0].value, null);
  assert.match(h.host.textContent, /Unknown/);
});
test('Add and remove actions maintain exactly one rating per existing pair', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('add:criterion').emit('click');
  let latest = h.commits.at(-1);
  assert.equal(latest.criteria.length, 2);
  assert.equal(latest.ratings.length, 2);
  const newC = latest.criteria[1].id;
  assert.equal(h.doc.activeElement, h.part(`criterion:${newC}:name`));
  assert.equal(h.part(`criterion:${newC}:card`).open, true);
  h.part('add:option').emit('click');
  latest = h.commits.at(-1);
  assert.equal(latest.options.length, 2);
  assert.equal(latest.ratings.length, 4);
  assert.deepEqual(normalizeDocument(latest), latest);
  const newO = latest.options[1].id;
  h.part(`criterion:${newC}:remove`).emit('click');
  latest = h.commits.at(-1);
  assert.equal(latest.criteria.length, 1);
  assert.equal(latest.ratings.length, 2);
  h.part(`option:${newO}:remove`).emit('click');
  latest = h.commits.at(-1);
  assert.equal(latest.options.length, 1);
  assert.equal(latest.ratings.length, 1);
});
test('Other form drafts, open details and matrix scroll survive local commits', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('criterion:c:card').open = true;
  h.part('criterion:c:name').value = 'Uncommitted criterion';
  h.part('rating:o:c:evidence-card').open = true;
  h.part('rating:o:c:evidence').value = 'Uncommitted evidence';
  h.part('matrix:scroll').scrollLeft = 125;
  h.part('option:o:name').value = 'Committed option';
  h.apply('option:o');
  assert.equal(h.part('criterion:c:name').value, 'Uncommitted criterion');
  assert.equal(h.part('criterion:c:card').open, true);
  assert.equal(h.part('rating:o:c:evidence').value, 'Uncommitted evidence');
  assert.equal(h.part('rating:o:c:evidence-card').open, true);
  assert.equal(h.part('matrix:scroll').scrollLeft, 125);
  assert.equal(h.commits[0].criteria[0].name, 'Time');
  assert.equal(h.commits[0].ratings[0].evidence, '');
  h.editor.render(fixture()); // external replacement discards old drafts
  assert.equal(h.part('criterion:c:name').value, 'Time');
  assert.equal(h.part('rating:o:c:evidence').value, '');
});
test('Empty editor supports authoring and hard limit prevents a thirteenth item', () => {
  const h = harness();
  h.editor.render({ version: 1, title: 'Blank', context: '', criteria: [], options: [], ratings: [] });
  assert.match(h.host.textContent, /Add at least one option and criterion/);
  for (let i = 0; i < 12; i++) h.part('add:criterion').emit('click');
  assert.equal(h.commits.at(-1).criteria.length, 12);
  assert.equal(h.part('add:criterion').disabled, true);
  h.part('add:criterion').emit('click');
  assert.equal(h.commits.length, 12);
  h.part('add:option').emit('click');
  assert.equal(h.commits.at(-1).ratings.length, 12);
});
test('Callback failure preserves the valid snapshot; destroy disables former controls', () => {
  const source = fixture();
  const h = harness(() => { throw new Error('Internal callback failure'); });
  h.editor.render(source);
  h.part('decision:title').value = 'Rejected';
  h.apply('decision');
  assert.equal(h.part('decision:title').value, 'Rejected');
  assert.match(h.host.textContent, /last valid decision is retained/);
  const button = h.part('add:criterion');
  h.editor.destroy();
  assert.equal(h.host.children.length, 0);
  button.emit('click');
  h.editor.render(source);
  assert.equal(h.host.children.length, 0);
});

test('Pending edits track valid and invalid drafts without mutation, and reset only when committed or replaced', () => {
  const h = harness();
  assert.equal(h.editor.hasPendingEdits(), false);
  h.editor.render(fixture());
  assert.equal(h.editor.hasPendingEdits(), false);
  h.part('criterion:c:name').value = 'Draft';
  assert.equal(h.editor.hasPendingEdits(), true);
  assert.equal(h.part('criterion:c:name').value, 'Draft');
  h.part('option:o:name').value = 'Another committed edit';
  h.apply('option:o');
  assert.equal(h.editor.hasPendingEdits(), true);
  assert.equal(h.part('criterion:c:name').value, 'Draft');
  h.apply('criterion:c');
  assert.equal(h.editor.hasPendingEdits(), false);
  h.part('rating:o:c:low').value = '35';
  h.apply('rating:o:c'); // missing high
  assert.equal(h.editor.hasPendingEdits(), true);
  assert.equal(h.part('rating:o:c:low').value, '35');
  const invalid = fixture();
  invalid.version = 99;
  h.editor.render(invalid);
  assert.equal(h.editor.hasPendingEdits(), true);
  h.editor.render(fixture());
  assert.equal(h.editor.hasPendingEdits(), false);
  // Initially blank numeric control with visibly invalid user input: browser
  // value may remain blank, but validity.badInput must still block export.
  h.part('rating:o:c:low').validity.badInput = true;
  assert.equal(h.editor.hasPendingEdits(), true);
  h.part('rating:o:c:low').validity.badInput = false;
  h.editor.destroy();
  assert.equal(h.editor.hasPendingEdits(), false);
});

test('Nonzero decimal underflow is rejected rather than silently converted to zero', () => {
  const h = harness();
  h.editor.render(fixture());
  h.part('rating:o:c:value').value = '1e-999';
  h.apply('rating:o:c');
  assert.equal(h.commits.length, 0);
  assert.match(h.host.textContent, /too small to represent/);
  assert.equal(h.editor.hasPendingEdits(), true);
  h.part('rating:o:c:value').value = '-0.000e-999';
  h.apply('rating:o:c');
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0].ratings[0].value, 0);
  assert.equal(h.editor.hasPendingEdits(), false);
});

test('Malformed native numeric draft cannot be erased by another form commit', () => {
  const h = harness();
  h.editor.render(fixture());
  const bad = h.part('rating:o:c:low');
  bad.validity.badInput = true;
  h.part('option:o:name').value = 'New option name';
  h.apply('option:o');
  assert.equal(h.commits.length, 0);
  assert.equal(h.part('rating:o:c:low'), bad);
  assert.equal(h.editor.hasPendingEdits(), true);
  assert.match(h.host.textContent, /Correct the invalid numeric draft/);
  bad.validity.badInput = false;
  h.apply('option:o');
  assert.equal(h.commits.length, 1);
  assert.equal(h.editor.hasPendingEdits(), false);
});
