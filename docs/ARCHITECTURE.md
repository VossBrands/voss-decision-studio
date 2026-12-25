# Architecture

Decision Studio separates document validation, decision analysis, editor
state, charts and report output. The browser runs locally and has no backend.
There is no network resolution of source data, third-party asset loading,
credential management, account system or telemetry in scope.

```text
                   local JSON document
                           |
                           v
                    model validation
                           |
                normalized decision model
                     |             |
                     v             v
              analysis engine     editor
                     |             |
                     +-------------+
                           |
                 visual insight / report
```

## Modules

| Module | Responsibility |
| --- | --- |
| `src/model.mjs` | Strict v1 schema, input bounds, safe copies, example documents, JSON import/export |
| `src/engine.mjs` | Weighted normalized scores, exclusions, uncertainty, leaders and sensitivity |
| `src/editor.mjs` | Model editing, validation and change callback |
| `src/visuals.mjs` | Score, uncertainty, evidence and sensitivity views |
| `src/report.mjs` | Deterministic self-contained Markdown and JSON reports |
| `src/app.mjs` | Workspace controller, page state, import, export, preset selection |
| `src/guard.mjs` | Baseline validation, explicit policy evaluation, deterministic change report |
| `src/guard-ui.mjs` | Local baseline lifecycle and live verdict for committed editor state |
| `scripts/decision-guard.mjs` | Bounded local-file CLI with machine-readable output and exit codes |
| `src/preview.mjs` | Local preview, constrained static resource delivery |
| `index.html`, `styles.css` | Static shell and responsive presentation |

See [CONTRACT.md](../CONTRACT.md) for exact interfaces, limitations and
validation rules.

## Version-1 document

The document contains a title, context, criteria, alternatives and a rating
for each alternative/criterion pair. IDs identify each category and rating
references. The schema accepts an empty criterion or option list while
authoring. There are at most 12 criteria, 12 options and 144 ratings. Imports
are bounded to 128 KiB.

A criterion includes a direction, weight from 0 to 100, finite normalization
bounds with minimum strictly less than maximum, a unit and an optional hard
threshold between those bounds. Each rating includes either a valid point
value or null, an optional explicit interval containing that value, and a
text evidence field. Both range endpoints must be supplied together, or
both null. An unknown point cannot have a numeric range. Normalization
returns a safe plain copy and rejects unsupported objects, fields and
identifiers.

Documents intentionally contain evidence text rather than externally
resolvable attachments or URLs. A string may describe a source, but the
app does not retrieve or validate that source.

## Calculation

For each numeric rating within its criterion's bounds:

- Benefit: normalized value = (point - minimum) / (maximum - minimum).
- Cost: normalized value = (maximum - point) / (maximum - minimum).

Score = 100 × sum(normalized value × criterion weight / total weight).
For example, equally weighted benefit and cost criteria each normalized to
0.8 result in a score of 80. Scores have no absolute meaning independent of
the entered weights, directions and bounds.

Thresholds are inclusive: a benefit must be at least its threshold; a cost
must be at most its threshold. A known failure takes precedence over
missing ratings. A missing rating with positive weight or an active
threshold makes an otherwise eligible option incomplete. Missing
zero-weight ratings with no threshold do not affect score readiness.
A zero total weight cannot yield a meaningful composite score.

Explicit ranges use the low and high endpoints to derive the corresponding
normalized contribution bounds. For cost criteria, the low raw value is the
more favorable value and the high raw value the less favorable one. A range
which allows both passing and failing a threshold is uncertain. A point
outside the threshold may be excluded by point assessment while its range
still permits a passing value.

Point-only inputs produce point-scenario assumptions, not real certainty.
The conditional robust leader is conservative: there must be a unique
ready point leader, no unresolved incomplete or uncertain candidate, and
the leader's lower score must strictly exceed the upper score of all
competitors not certainly excluded. Active ratings of eligible alternatives
must have explicit ranges, including an explicitly equal low/high if that
is the intended assumption. No robust label is established by absence
of a range.

The result is a deterministic ranking model, not a proof. Inputs can have
dependencies, trade-offs, measurement error or nonlinear outcomes absent
from this model.

## Discrete sensitivity

The sensitivity analyzer samples a selected criterion's weight at 0, 5,
10, and subsequent multiples of 5 up to 100. It scales other weights
proportionally within the remaining allocation. If no other weight can be
rescaled, some grid points cannot make a comparison; they should not be
treated as zero-score observations. A grid point where the leader set
changes signals a sampled change, not an exact threshold.

## Reporting

Reports recompute the analysis from a normalized copy of the document,
even if a caller already has a result. This makes a forged or stale UI
result irrelevant to the exported analysis. JSON contains the normalized
source and its computed assessment, without clock timestamps or caller
metadata. Markdown uses dynamically fenced literal data spans, visibly
escapes control and markup characters, records missing evidence and
uncertainty, and does not present user text as a link.

The exports are decision assessments, not approvals. A JSON assessment is
not the same shape as the raw importable decision document. Use document export for reimporting; use reports for
evidence and communication.

## Decision Regression Guard v0.2

The guard is a separate evaluator on top of the stable v1 decision model.
It stores a normalized baseline document and an explicit policy, then
evaluates a separately normalized candidate. The existing scoring engine,
not a second ranking algorithm or language model, computes the results.
Guard output contains only an assessment summary, named check results and
identity-based cell change fields.

```text
             baseline v1 + policy           candidate v1
                     |                           |
                     v                           v
                 validate                     validate
                     |                           |
                     +------- compare definition-+
                     |                           |
                     v                           v
              evaluate baseline            evaluate candidate
                     |                           |
                     +--------- assert policy ---+
                                  |
                       pass or review + changes
```

The baseline is strictly validated and must pass its own selected policy.
Definition comparison uses identity and field equality; array order is
not itself drift. Titles/context, criterion membership and definition, and
option membership, names and option notes are invariant. Rating values,
explicit range endpoints and rating evidence notes may evolve and are
tracked by option/criterion pair and changed field names. Review the raw
document diff separately because the cell report enumerates rating changes,
not a complete document diff.

The guard tests positive total weight, adequate ready alternatives, no
incomplete or threshold-uncertain rows, a finite score for the selected
alternative, unique point leadership and a requested minimum score margin.
Optional checks require the engine's conditional robust leadership and
nonblank evidence notes for active selected ratings. Passing the evidence
check verifies text presence, not accuracy, authenticity or completeness
of due diligence. The baseline does not establish authorization or a
digital signature.

The browser retains one baseline in memory across committed decision
changes and example switches. It requires explicit baseline creation and
prevents creation or report export against uncommitted edits. There is no
automatic storage or external service. The baseline can be exported as a
separate, versioned document and imported after validation.

The CLI processes bounded UTF-8 data from regular local files only and
does not write or replace the baseline. It evaluates the same policy as
the browser. For precise schema, checks and exit codes see
[GUARD-CONTRACT.md](../GUARD-CONTRACT.md) and [Decision Regression Guard](DECISION-GUARD.md).

## Optional development agent workflow

The project-local `.codex/agents/decision-reviewer.toml` follows the
standalone profile schema in
[OpenAI's custom subagents guide](https://learn.chatgpt.com/docs/agent-configuration/subagents#custom-agents).
It references the project-local review skill and asks for read-only
inspection, evidence-based findings and no publication. It does not enforce
a separate read-only sandbox or increase concurrent agent limits; actual
permissions remain those of the parent session and host policy.

The profile is optional, independent of the browser runtime. Runtime
discovery or actual model invocation must be separately verified before
claiming supported execution. No specific model is pinned and no agent is
installed by running the application.
