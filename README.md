# Voss Decision Studio

An independent, local-first decision workbench for exploring trade-offs
between alternatives with weighted criteria, explicit uncertainty ranges,
hard constraints and recorded evidence.

**Private prototype.** The included scenarios are fictional, not verified
vendor evaluations. Further distribution, licensing and public release
require explicit approval. The tool is for structured decision support, not
automatic decision-making or a guarantee of the best outcome.

## Start locally

Use a trusted checkout and an existing Node.js 22+ runtime. The browser
application requires no runtime dependencies and no external services.

```sh
npm test
npm run preview
```

Open the loopback address printed by the preview server. Stop it with Ctrl+C.
The preview is a local development server, not production hosting.

## Explore a decision

- Name the decision and alternatives; record their context and rationale.
- Define criteria, weights, direction (benefit or cost), normalization bounds
  and optional minimum or maximum hard thresholds.
- Enter comparable measurements and optional explicit low/high ranges.
  Record where each measurement came from, or mark it unknown.
- Compare point scores, modeled ranges, completeness and threshold behavior.
- Explore how reweighting one criterion changes point-score leaders on a
  discrete sensitivity grid.
- Export local JSON documents and JSON or Markdown assessments.

The initial database, hosting and workflow examples are deliberately
synthetic. Substitute your own qualified measurements before relying on
them. Missing required ratings remain visible; unknown is not treated as zero.

## What the assessment means

Scores are a weighted linear calculation using user-entered criteria,
values and normalization bounds. An option which fails a hard threshold
can be excluded even when its apparent score is attractive. A crossing
interval is explicitly uncertain. A conditional robust leader requires
strict separation across the entered intervals and no unresolved eligible
competitor; point-only ratings cannot prove that dominance.

Sensitivity results sample a finite grid. They cannot establish an exact
switch point, probability, confidence interval, forecast or optimal
decision under dependencies between criteria. Independent evidence and
accountable approval still matter.

## Architecture and safety

See [Usage](docs/USAGE.md), [Architecture](docs/ARCHITECTURE.md),
[Security](docs/SECURITY.md) and the [contract](CONTRACT.md).
The browser processes local files in memory and has no reason to transmit
your documents. Import is strictly validated. Report exports preserve a
normalized document and recomputed analysis rather than trusting a
caller-supplied result.

Development status and verification gaps are tracked in
[Project Status](PROJECT_STATUS.md) and [Task Queue](TASK_QUEUE.md).
The [optional review skill](.agents/skills/decision-review/SKILL.md) and
[Codex profile](.codex/agents/decision-reviewer.toml) document a
review-only engineering workflow; they are not required to run the app.

## Offline private preview

```sh
node scripts/pack-standalone.mjs decision-preview.html
```

Open the resulting HTML in a trusted modern browser. It contains the exact
reviewed static modules, CSS and hash-based CSP; there is no remote script
or style loading. The pack command refuses an existing output file.
An HTML preview is not a public deployment. The editor commits explicit
form edits; apply or discard pending edits before switching examples,
importing or exporting. The decision document can be retained only through
explicit export. Standard JSON parsing applies last-property semantics for
duplicate textual keys; matrix entry identities remain strictly validated.
Numbers use IEEE-754 binary64 and score differences within 1e-9 are
treated as ties.

[Actual private prototype screenshot](docs/preview-desktop.png) · [Sensitivity analysis](docs/preview-sensitivity.png) · [Verification](docs/VALIDATION.md)
