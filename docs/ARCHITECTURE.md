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
