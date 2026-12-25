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

## Accessibility

Use the keyboard to reach form controls, selector controls and visible
actions. Read numeric values and textual labels instead of relying on
chart color alone; consult the associated table for precise values.
Small screens may require horizontal scrolling inside the rating matrix or
analysis table. Browser and assistive-technology support require actual
testing in the intended environment; no formal accessibility conformance
claim is made.
