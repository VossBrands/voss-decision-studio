# Decision Regression Guard v0.2

Most decision assessments answer a question about a single set of inputs:
which option leads under the current scoring model? Decision Regression
Guard adds repeatability to that question. It lets an engineering reviewer
record which alternative was selected, what course of assessment must not
change silently, and what modeled leadership conditions should remain true
as measurements evolve.

This is an experimental implementation of a versioned decision assertion, not an AI
judge, an externally verified benchmark, a policy compliance certification,
or autonomous approval.

## Model and baseline

The original version-1 decision model stores options, criteria and ratings.
A versioned baseline wraps a strictly validated copy of that document and an
explicit policy. The format is:

```json
{
  "version": 1,
  "kind": "decision-baseline",
  "decision": {
    "version": 1,
    "title": "Example",
    "context": "Fictional engineering review",
    "criteria": [],
    "options": [],
    "ratings": []
  },
  "policy": {
    "selectedId": "A",
    "minMargin": 5,
    "requireRobust": false,
    "requireEvidenceNotes": true
  }
}
```

This fragment illustrates the shape only. Its empty embedded decision is
not a valid baseline because it cannot pass a selected-option policy.
Build a real synthetic candidate in the editor or provide a fully populated
version-1 document to `createBaseline`.

The policy identifies one existing option by ID, sets the requested minimum
point-score margin in the inclusive range 0–100, and selects whether
conditional interval dominance and nonblank evidence notes are required.
No baseline is valid merely because its schema matches: baseline creation,
normalization and import require that the embedded model pass every selected
assertion. The current implementation has no cryptographic signature or
external approval metadata. Preserve the reviewed baseline through an
authorized version-control process.

## Named assertions

| Stable code | Pass means |
| --- | --- |
| `definition` | The candidate preserves the invariant decision definition. |
| `completeness` | No incomplete or threshold-uncertain rows, positive combined weight, at least two ready alternatives, and a finite score for the selected alternative. |
| `unique-leader` | The selected alternative is the unique point-score leader after eligibility filtering. |
| `margin` | The selected score minus the next highest ready score meets the chosen minimum (a tolerance no larger than 1e-9 score points handles numerical differences). At least two ready options are required. |
| `robustness` | The requirement is disabled, or the engine's conservative conditional interval dominance names the selected option. |
| `evidence-notes` | The requirement is disabled, or each active rating of the selected option has a nonblank evidence note. |

A required robustness check relies on explicit ranges; point-only scenarios
cannot establish robust leadership. A nonblank evidence note is not an
evaluation of the note's trustworthiness. Review the actual measurements
and their sources separately. An inactive criterion with zero weight and
no threshold is not an active evidence requirement.

Every check must pass for the guard verdict `pass`. Any failed assertion
requires a `review` verdict. Valid review inputs still produce a structured
result. Invalid source or baseline input is a separate error.

## Changes and invariants

The guard compares the baseline's title and context, criterion identities
and definitions, and alternative identities, names and option notes. For criteria, name,
direction, weight, normalization bounds, threshold and unit are invariant.
Adding/removing an alternative or criterion also changes the definition.
Array reordering is harmless when the identity/field definitions are the same.
A definition change requires review independent of whether the selected
alternative still scores highest.

Rating measurements and evidence may change. The report identifies
each changed option/criterion cell and the specific changed field names:
`value`, `low`, `high`, `evidence`; new or absent cells are marked
`added` or `removed`. It does not reproduce raw before/after values
or notes in this change list. Option notes are part of the definition
invariant; editing one requires review and does not appear as a rating-cell
change. Editing a rating evidence note is permitted and recorded as a
changed rating field. The private source document diff is still necessary
to review all changes.

Reevaluation is performed even when the definition changes. This surfaces
how assumptions drifted while refusing to treat the changed definition as
automatically equivalent. Repairing the definition or choosing a new policy
is a deliberate review task. The guard never rewrites the baseline.

## Synthetic review workflow

For illustration, imagine two fictional alternatives assessed on a single
benefit criterion with minimum 0, maximum 100, weight 100 and no threshold.
A's point is 80 and B's point is 65. Explicitly choosing A with minimum
margin 10 establishes a point margin of 15 if the other requirements pass.

A new measurement B=70 preserves a margin of 10. This is eligible for a
pass if all other assertions still hold. A measurement B=75 narrows the
margin to 5, requiring review. Changing the criterion weight or bounds
also requires review under the invariant decision definition. Replacing
point scores with ranges requires considering the interval conditions,
rather than pretending that the score is independently verified.

These numbers are hypothetical calculations, not results from real vendor
benchmarks or evidence of a tested running application.

To reproduce locally:

1. Open a trusted local workbench.
2. Create a fictional model and apply all edits.
3. Choose A, set minimum margin 10, and choose your optional requirements
   deliberately. Create and export the baseline.
4. Export a raw source candidate after changing B's rating.
5. Inspect the guard's verdict and changed fields. Export the structured
   report for private review.
6. Re-run using the CLI from the same checkout and compare the full JSON
   output. A rerun should use exactly the same baseline, candidate and
   engine revision.

If a rating is missing or threshold-uncertain, the completeness assertion
requires review. Removing a competing option or changing the evaluation
definition does not silently make the selected alternative acceptable.

## CLI contract

Use Node.js 22+ in a trusted checkout:

```sh
node scripts/decision-guard.mjs baseline.json candidate.json
```

The repository also supplies fictional workflow examples with expected
pass and review verdicts:

```sh
node scripts/decision-guard.mjs examples/workflow-baseline.json examples/workflow-pass.json
node scripts/decision-guard.mjs examples/workflow-baseline.json examples/workflow-review.json
```

The pass candidate changes a rating evidence note without changing the
decision definition. The review candidate changes a staged-audit estimate
and range, illustrating a modeled regression against the selected policy.
These expectations are conditions to verify in the executable fixture
test, not an assertion that this documentation itself ran the commands.

Both inputs are local regular UTF-8 JSON files. The baseline is at most
256 KiB; the raw v1 candidate decision is at most 128 KiB. The CLI accepts
a decision document as its candidate, not a JSON assessment report or another
baseline wrapper. It reads only those paths, does not write the original
files or create a replacement baseline, and does not resolve remote content.

The valid-input stdout document contains:

- `version`: report schema version.
- `verdict`: `pass` or `review`.
- `checks`: stable codes, status and short details.
- `baseline` and `candidate`: selected ID, score (null if unavailable),
  leader IDs and conditional robust-leader ID (or null).
- `changes`: deterministically ordered option/criterion cells and changed
  field names, without raw before/after evidence.

| Exit code | Interpretation |
| --- | --- |
| 0 | Input valid; every modeled assertion passes. |
| 1 | Input valid; at least one assertion requires review. |
| 2 | Input invalid or local read/processing failure; no valid guard verdict. |

For valid inputs the command writes the JSON report to stdout. Input failure
uses a short generic stderr diagnostic, not raw private data or path details.
Treat any run failure as a reason to investigate, not as approval or a
reason to update the baseline automatically.

## Version control and privacy

The useful integration pattern is a locally re-runnable review check,
potentially invoked by a separately authorized private CI workflow. Preserve
the reviewed baseline, candidate and exact engine revision. A comparison
result may help a maintainer understand why an assumption changed;
the accountable decision-maker still verifies facts and determines whether
the change is acceptable.

The baseline includes the complete original model. The report is less
verbose but still contains identifiers and scores. Restrict their
distribution according to the underlying decision's sensitivity. The MIT license applies only to this original repository. No independent benchmark
verification is included. No claims of uniqueness,
market leadership, or legal proof of invention are made.
