import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mountGuard } from '../src/guard-ui.mjs';
import { createBaseline, parseBaseline, stringifyBaseline, checkDecision } from '../src/guard.mjs';

// Minimal synthetic DOM: validates DOM/event contracts, safe text handling and
// async file races without pretending to test a rendered real browser.
class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.listeners = new Map();
    this._text = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.validity = { badInput: false };
    this.clickCount = 0;
  }
  setAttribute(key, value) {
    this.attrs.set(key, String(value));
    if (key === 'value') this.value = String(value);
  }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  get options() { return this.tagName === 'SELECT' ? this.children : undefined; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  set innerHTML(_) { throw new Error('Unsafe DOM operation'); }
  append(...children) {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this._text = '';
    this.append(...children);
  }
  addEventListener(kind, fn) { this.listeners.set(kind, [...this.listeners.get(kind) || [], fn]); }
  emit(kind) {
    const event = { type: kind, preventDefault() { this.defaultPrevented = true; } };
    const pending = (this.listeners.get(kind) || []).map((fn) => fn(event));
    return { event, done: Promise.all(pending) };
  }
  click() { if (!this.disabled) { this.clickCount++; return this.emit('click'); } }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
}
function harness() {
  const doc = {
    createElement: (tag) => new Element(doc, tag),
    createTextNode: (text) => { const node = new Element(doc, '#text'); node.textContent = text; return node; },
  };
  const host = new Element(doc, 'article');
  const downloads = [];
  const notices = [];
  let allowed = true;
  const guard = mountGuard(host, {
    onDownload(...args) { downloads.push(args); },
    canUse() { return allowed; },
    onStatus(message) { notices.push(message); },
  });
  const walk = (node) => [node, ...node.children.flatMap(walk)];
  const label = (str) => walk(host).find((e) => e.getAttribute('aria-label') === str);
  const btn = (str) => walk(host).find((e) => e.tagName === 'BUTTON' && e.textContent === str);
  const input = label('Import baseline JSON file');
  const form = label('Baseline policy');
  const select = label('Selected option for baseline');
  const margin = label('Minimum point-score margin');
  const toggles = walk(host).filter((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'checkbox');
  const verdict = () => walk(host).find((e) => String(e.className).split(' ').includes('guard-verdict'))?.textContent;
  const create = () => assert.equal(form.emit('submit').event.defaultPrevented, true);
  return { host, guard, downloads, notices, label, btn, input, form, select, margin, toggles, verdict, create, walk,
    setAllowed(value) { allowed = value; } };
}
function fixture() {
  return {
    version: 1, title: 'Reviewed comparison', context: 'Fictional test fixture only.',
    criteria: [{ id: 'criterion', name: 'Criterion', direction: 'benefit', weight: 100, min: 0, max: 100, threshold: null, unit: '' }],
    options: [{ id: 'a', name: '<img src=x onerror="bad">', note: '' }, { id: 'b', name: 'Alternative B', note: '' }],
    ratings: [
      { optionId: 'a', criterionId: 'criterion', value: 90, low: 80, high: 95, evidence: 'SYNTHETIC PRIVATE EVIDENCE A' },
      { optionId: 'b', criterionId: 'criterion', value: 50, low: 40, high: 60, evidence: 'SYNTHETIC PRIVATE EVIDENCE B' },
    ],
  };
}
const baseline = () => createBaseline(fixture(), { selectedId: 'a', minMargin: 0, requireRobust: true, requireEvidenceNotes: true });
function fileFromBytes(bytes) {
  const view = Uint8Array.from(bytes);
  return { size: view.byteLength, async arrayBuffer() { return view.buffer; } };
}
function fileFromText(text) { return fileFromBytes(new TextEncoder().encode(text)); }
async function importFile(h, file) {
  h.input.files = [file];
  await h.input.emit('change').done;
}

test('Initial rendering selects eligible unique leader but never creates a baseline', () => {
  const h = harness();
  h.guard.render(fixture());
  assert.equal(h.select.value, 'a');
  assert.match(h.verdict(), /No baseline loaded/);
  assert.equal(h.btn('Export baseline').disabled, true);
  assert.equal(h.btn('Export guard report').disabled, true);
  assert.ok(!h.walk(h.host).some((e) => e.tagName === 'IMG'));
  h.btn('Export baseline').emit('click'); // handler itself fails closed too
  assert.equal(h.downloads.length, 0);
  h.create();
  assert.match(h.verdict(), /PASS · policy holds/);
  assert.equal(h.btn('Create baseline').disabled, true);
  assert.equal(h.btn('Import baseline').disabled, true);
  assert.equal(h.select.disabled, true);
  assert.equal(h.btn('Export baseline').disabled, false);
});
test('Explicit policy and exports are deterministic; report excludes raw evidence', () => {
  const h = harness();
  h.guard.render(fixture());
  h.margin.value = '35.5';
  h.toggles[0].checked = true;
  h.toggles[1].checked = true;
  h.create();
  assert.match(h.verdict(), /PASS · policy holds/);
  h.btn('Check current decision').click();
  h.btn('Export baseline').click();
  h.btn('Export guard report').click();
  assert.deepEqual(h.downloads.map((r) => r.slice(1)), [
    ['decision-baseline.json', 'application/json'], ['decision-guard-report.json', 'application/json'],
  ]);
  const parsed = parseBaseline(h.downloads[0][0]);
  assert.deepEqual(parsed.policy, { selectedId: 'a', minMargin: 35.5, requireRobust: true, requireEvidenceNotes: true });
  assert.deepEqual(JSON.parse(h.downloads[1][0]), checkDecision(parsed, fixture()));
  assert.ok(!h.downloads[1][0].includes('SYNTHETIC PRIVATE EVIDENCE'));
  assert.match(h.downloads[0][0], /SYNTHETIC PRIVATE EVIDENCE/);
});
test('Baseline remains independent across edits; review details and changed cells are rendered', () => {
  const h = harness();
  const original = fixture();
  h.guard.render(original);
  h.create();
  const revised = fixture();
  revised.ratings[0].value = 20;
  revised.ratings[0].low = 10;
  revised.ratings[0].high = 30;
  revised.ratings[0].evidence = 'CHANGED EVIDENCE NEVER EXPOSED IN REPORT';
  h.guard.render(revised);
  assert.match(h.verdict(), /REVIEW · policy needs attention/);
  assert.match(h.host.textContent, /Changed rating cells \(1\)/);
  assert.match(h.host.textContent, /value, low, high, evidence/);
  assert.ok(!h.host.textContent.includes('CHANGED EVIDENCE NEVER EXPOSED IN REPORT'));
  h.btn('Export baseline').click();
  assert.deepEqual(parseBaseline(h.downloads[0][0]).decision, original);
  const drift = fixture();
  drift.title = 'Different definition';
  h.guard.render(drift);
  assert.match(h.verdict(), /REVIEW/);
  assert.match(h.host.textContent, /Review the decision definition/);
  h.guard.render(original);
  assert.match(h.verdict(), /PASS/);
});
test('Guard actions fail closed while editor input is pending', async () => {
  const h = harness();
  h.guard.render(fixture());
  h.setAllowed(false);
  h.create();
  assert.match(h.verdict(), /No baseline loaded/);
  h.btn('Import baseline').click();
  assert.equal(h.input.clickCount, 0);
  await importFile(h, fileFromText(stringifyBaseline(baseline())));
  assert.match(h.verdict(), /No baseline loaded/);
  h.setAllowed(true);
  h.create();
  h.setAllowed(false);
  h.btn('Check current decision').click();
  h.btn('Export baseline').click();
  h.btn('Export guard report').click();
  assert.equal(h.downloads.length, 0);
  assert.match(h.notices.at(-1), /Unapplied edits/);
  h.btn('Clear baseline').click();
  assert.match(h.verdict(), /No baseline loaded/);
});
test('Nonleader, impossible margin, and numeric underflow cannot create a baseline', () => {
  const h = harness();
  h.guard.render(fixture());
  h.select.value = 'b';
  h.select.emit('change');
  h.create();
  assert.match(h.verdict(), /No baseline loaded/);
  h.select.value = 'a';
  h.margin.value = '70';
  h.create();
  assert.match(h.verdict(), /No baseline loaded/);
  h.margin.value = '1e-999';
  h.create();
  assert.match(h.notices.at(-1), /representable minimum margin/);
  h.margin.value = '0';
  h.create();
  assert.match(h.verdict(), /PASS/);
});
test('Local baseline importer requires bounded strict UTF-8, passes strict schema, refuses replacing loaded baseline', async () => {
  const h = harness();
  h.guard.render(fixture());
  h.btn('Import baseline').click();
  assert.equal(h.input.clickCount, 1);
  await importFile(h, { size: 256 * 1024 + 1, arrayBuffer() { throw new Error('must not read oversized file'); } });
  assert.match(h.notices.at(-1), /import rejected/);
  await importFile(h, fileFromBytes([0xc3, 0x28]));
  assert.match(h.notices.at(-1), /import rejected/);
  await importFile(h, fileFromText('{"kind":"decision-baseline"}'));
  assert.match(h.notices.at(-1), /import rejected/);
  assert.match(h.verdict(), /No baseline loaded/);
  const valid = stringifyBaseline(baseline());
  await importFile(h, fileFromText(valid));
  assert.match(h.verdict(), /PASS/);
  assert.equal(h.toggles[0].checked, true);
  assert.equal(h.toggles[1].checked, true);
  await importFile(h, fileFromText('malformed'));
  assert.match(h.verdict(), /PASS/);
  h.btn('Export baseline').click();
  assert.equal(h.downloads[0][0], valid);
});
test('Clear or destroy cancels an asynchronous baseline read; late read cannot recreate it', async () => {
  const h = harness();
  h.guard.render(fixture());
  const bytes = new TextEncoder().encode(stringifyBaseline(baseline()));
  let resolve;
  h.input.files = [{ size: bytes.length, arrayBuffer: () => new Promise((r) => { resolve = r; }) }];
  const pending = h.input.emit('change').done;
  assert.equal(h.btn('Clear baseline').disabled, false);
  h.btn('Clear baseline').click();
  resolve(bytes.buffer);
  await pending;
  assert.match(h.verdict(), /No baseline loaded/);
  let resolveAgain;
  h.input.files = [{ size: bytes.length, arrayBuffer: () => new Promise((r) => { resolveAgain = r; }) }];
  const late = h.input.emit('change').done;
  h.guard.destroy();
  resolveAgain(bytes.buffer);
  await late;
  assert.equal(h.host.children.length, 0);
});
test('If drafts arise during import, do not load the asynchronously parsed baseline', async () => {
  const h = harness();
  h.guard.render(fixture());
  const bytes = new TextEncoder().encode(stringifyBaseline(baseline()));
  let resolve;
  h.input.files = [{ size: bytes.length, arrayBuffer: () => new Promise((r) => { resolve = r; }) }];
  const pending = h.input.emit('change').done;
  h.setAllowed(false);
  resolve(bytes.buffer);
  await pending;
  assert.match(h.verdict(), /No baseline loaded/);
  assert.match(h.notices.at(-1), /Unapplied edits/);
});
test('Invalid replacement candidate cannot yield a stale export; baseline remains exportable', () => {
  const h = harness();
  h.guard.render(fixture());
  h.create();
  h.guard.render({ version: 99 });
  assert.match(h.verdict(), /REVIEW · check unavailable/);
  assert.equal(h.btn('Export guard report').disabled, true);
  h.btn('Export guard report').emit('click');
  assert.equal(h.downloads.length, 0);
  h.btn('Export baseline').click();
  assert.equal(h.downloads.length, 1);
  h.guard.render(fixture());
  assert.match(h.verdict(), /PASS/);
});
