# User guide

## Start

Use an existing Node.js 22+ runtime:

```sh
npm test
npm run preview
```

Open the URL printed by the process. The preview is intended for your
computer only. Do not expose it as a public server.

## Build a decision model

Start with a fictional preset or edit the current model. Record the decision
title and context. Add the alternatives that might be considered. Define
unique criteria with relevant units, a direction (higher is better for
benefit; lower is better for cost), comparable bounds and relative weights.

Specify a hard threshold only for a real constraint. For example, a
synthetic demonstration could have a maximum cost of 80 units and a minimum
capacity of 10 units. A hard threshold is different from an ordinary
weight: a failed threshold cannot be rescued by a high score elsewhere.

Enter the point value for each rating. Mark unknown measurements as unknown.
Where the uncertainty can be reasonably bounded, enter both low and high
values inclusive of the point. Supply comparable evidence or identify the
value honestly as hypothetical. Explicit equal lower and upper bounds are
a modeled certainty assumption; they should not be entered just to make a
robust label appear.

The editor may reject a proposed edit if it is inconsistent with another
value or document constraint. Review the message and correct the proposed
measurement rather than trusting an invalid model.

## Interpret results

The point-score leaders reflect the current weights and measurements.
An incomplete option may lack a required rating. An excluded option fails
at least one hard threshold at the entered point. Crossing an active
threshold anywhere within an explicit interval signifies uncertainty.

A modeled robust leader is a stronger, conditional result across the
provided ranges, not a probability or independently verified decision.
Review missing data and uncertain thresholds first. Do not treat unknown
as a score of zero or a missing interval as proof that the point is exact.

Select a criterion to explore sensitivity. The sampled chart shows the
impact of reallocating weights. A change observed between samples can
suggest that the decision is sensitive to weights; it does not compute the
exact switching boundary.

## Save, restore and report

- Export the source decision document as JSON for later import.
- Import a local source document to reopen an edited decision. It must
  satisfy the supported version, shape and bounds.
- Export a Markdown or JSON assessment for review and communication. Reports
  include the entered model and computed analysis with important caveats
  and do not record an approval decision.

The report may contain confidential evidence or decision context you typed
into the workspace. Inspect it before sharing. The tool does not contact
external evidence URLs. It does not verify real vendor products or retrieve
current market information.

## Turn an assessment into a regression assertion

1. Apply any pending editor changes. Choose a decision whose active
   measurements and thresholds have been reviewed.
2. In the guard panel, explicitly choose the alternative whose continued
   leadership is important, and set a minimum point-score margin from
   0 to 100 score points. Select the optional robust-leadership and evidence
   note requirements according to your actual review standard.
3. Create the baseline. It must pass its own policy; do not weaken a policy
   simply to obtain a passing result. This creation does not approve a
   business decision.
4. Export the baseline JSON and the raw decision JSON separately if you
   need to keep the review reproducible. Keep these artifacts private.
5. Change the committed model or open a candidate decision. The guard
   evaluates the candidate against the same baseline. It shows whether
   each assertion passes, which exact rating fields changed and whether
   the definition changed (including changes to an alternative's note). A changed definition requires review; it is
   not fixed by a favorable new point score.
6. If a review is required, inspect both decision documents, including
   option notes and evidence text, before deciding whether the assumptions
   remain defensible. Export the guard report to retain the assessment.
   Replacing a baseline is a deliberate new review, not an automatic update.

Import or clear a baseline using the guard controls. The current baseline
is retained when switching or editing decisions until it is explicitly
cleared or replaced. Apply or discard unsaved form edits before actionable
exports or baseline creation.

### Re-run in a local shell

Export a baseline to `baseline.json` and another raw decision document to
`candidate.json`. From a trusted checkout:

```sh
node scripts/decision-guard.mjs baseline.json candidate.json
```

Exit codes are 0 (valid input and policy passes), 1 (valid input requiring
review), and 2 (invalid input or local read failure). For exits 0 and 1,
stdout is a deterministic JSON report. Exit 2 is an input/processing
failure, not a policy verdict. The CLI does not change either file.
Use the same baseline file and engine revision to reproduce an assessment;
this is not a signed record of an approval.

For examples and output semantics, see
[Decision Regression Guard](DECISION-GUARD.md).

## Accessibility

Use the keyboard to reach form controls, selector controls and visible
actions. Read numeric values and textual labels instead of relying on
chart color alone; consult the associated table for precise values.
Small screens may require horizontal scrolling inside the rating matrix or
analysis table. Browser and assistive-technology support require actual
testing in the intended environment; no formal accessibility conformance
claim is made.
