import test from "node:test";
import assert from "node:assert/strict";
import { markdownReport, jsonReport } from "../src/report.mjs";
import { normalizeDocument } from "../src/model.mjs";
import { evaluate } from "../src/engine.mjs";

function example() {
  return {
    version: 1,
    title: "Synthetic options",
    context: "Compare fictional estimates",
    criteria: [
      {id: "quality", name: "Quality", direction: "benefit", weight: 60, min: 0, max: 100, threshold: 50, unit: "points"},
      {id: "cost", name: "Cost", direction: "cost", weight: 40, min: 0, max: 100, threshold: null, unit: "units"}
    ],
    options: [
      {id: "A", name: "Option Alpha", note: "Example only"},
      {id: "B", name: "Option Beta", note: "Example only"},
      {id: "C", name: "Option Gamma", note: "Uncertain active input"}
    ],
    ratings: [
      {optionId: "A", criterionId: "quality", value: 90, low: 80, high: 95, evidence: "Hypothetical measured value; replace with own evidence"},
      {optionId: "A", criterionId: "cost", value: 20, low: 10, high: 30, evidence: "Hypothetical measured value; replace with own evidence"},
      {optionId: "B", criterionId: "quality", value: 40, low: 35, high: 60, evidence: "Illustrative range"},
      {optionId: "B", criterionId: "cost", value: 10, low: null, high: null, evidence: ""},
      {optionId: "C", criterionId: "quality", value: null, low: null, high: null, evidence: ""},
      {optionId: "C", criterionId: "cost", value: 30, low: null, high: null, evidence: ""}
    ]
  };
}

test("JSON report recomputes normalized analysis without trusting supplied results", () => {
  const doc = example();
  const report = JSON.parse(jsonReport(doc, {version: 999, metadata: "not for export", robustLeader: "forged"}));
  const normalized = normalizeDocument(doc);
  assert.deepEqual(report, {version: 1, document: normalized, analysis: evaluate(normalized)});
  assert.equal(JSON.stringify(report).includes("not for export"), false);
  assert.equal(jsonReport(doc), jsonReport(doc, {other: true}));
  assert.deepEqual(doc, example());
});

test("Markdown reports scores, exclusion, uncertainty, missing evidence, ranges and decision status", () => {
  const doc = example();
  const md = markdownReport(doc, {rows: [{name: "FAKE"}]});
  assert.match(md, /Point score: 86\.00/);
  assert.match(md, /Status: excluded/);
  assert.match(md, /Status: incomplete/);
  assert.match(md, /Uncertain thresholds: ` quality `/);
  assert.match(md, /Missing required ratings: ` quality `/);
  assert.match(md, /Entered value: unknown/);
  assert.match(md, /Evidence: not supplied/);
  assert.match(md, /point-only/);
  assert.match(md, /No decision is automatically approved/);
  assert.doesNotMatch(md, /FAKE/);
  assert.equal(md, markdownReport(doc));
  assert.deepEqual(doc, example());
});

test("Markdown isolates hostile data in dynamic code spans and neutralizes raw HTML and line breaks", () => {
  const doc = example();
  doc.title = 'Injected </code><script>alert(1)</script>';
  doc.context = "`\n# New heading\n[external](https://example.test) ``` www.example.test";
  doc.criteria[0].name = "<img src=x onerror=alert(1)>";
  doc.options[0].note = '\u202Elink\n- fabricated item&';
  doc.ratings[0].evidence = "[label](javascript:alert(1))\n````\n<!-- comment -->";
  const md = markdownReport(doc);
  assert.doesNotMatch(md, /<\/?(?:script|code|img)|<!--/);
  assert.doesNotMatch(md, /\n# New heading|\n- fabricated item/);
  assert.match(md, /\\u003cscript\\u003e/);
  assert.match(md, /\\u202e/);
  // Three backticks in the context imply a surrounding four-backtick fence.
  assert.match(md, /Context: ```` `\\u000a# New heading.+````\n/);
  // Four in evidence imply a fence of five.
  assert.match(md, /Evidence: ````` \[label\]/);
});

test("empty authoring documents remain explicitly incomplete, not a zero-score recommendation", () => {
  const doc = {version: 1, title: "Draft", context: "", criteria: [], options: [], ratings: []};
  const md = markdownReport(doc);
  assert.match(md, /No criteria entered/);
  assert.match(md, /No options entered/);
  assert.match(md, /Conditional robust leader \(ID\): not established/);
  assert.deepEqual(JSON.parse(jsonReport(doc)).analysis.rows, []);
});

test("reports reject untrusted invalid source, including extra fields", () => {
  const doc = example();
  doc.token = "not permitted";
  assert.throws(() => jsonReport(doc));
  assert.throws(() => markdownReport(doc));
});

test("supplied analysis is not accessed, even if it contains throwing property accessors", () => {
  const external = {get rows() {throw new Error("must not read supplied analysis");}};
  const doc = example();
  assert.equal(jsonReport(doc, external), jsonReport(doc));
  assert.equal(markdownReport(doc, external), markdownReport(doc));
});
