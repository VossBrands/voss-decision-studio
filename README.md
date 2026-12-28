# Voss Decision Studio

An independent, local-first decision workbench for exploring trade-offs
between alternatives with weighted criteria, explicit uncertainty ranges,
hard constraints and recorded evidence. The experimental v0.2 release turns a
selected decision into a versioned, rerunnable regression guard.

**Experimental release.** The included scenarios are fictional, not verified
vendor evaluations. The tool is for structured decision support, not
automatic decision-making or a guarantee of the best outcome.

[Try the public experimental v0.2 demo](https://vossbrands.github.io/voss-decision-studio/)
· [v0.2.0 prerelease and verification](https://github.com/VossBrands/voss-decision-studio/releases/tag/v0.2.0).
The public demo serves the static application; decision processing remains local.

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
- Explicitly select an alternative and baseline policy, then compare future
  decision inputs against the frozen definition and acceptance conditions.
- Re-run the same local guard with a baseline JSON and candidate decision JSON
  to obtain a deterministic JSON verdict for review.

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

## Decision Regression Guard

A decision record captures an assessment at one point in time. The guard
adds an explicit, versioned policy: a selected alternative must remain
the unique point leader, retain a minimum score margin over the next
ready alternative, avoid incomplete or threshold-uncertain choices, and
respect the original decision definition. The reviewer can also require
conditional interval dominance and nonblank evidence notes for all active
ratings of the selected alternative.

A created or imported baseline must satisfy its own policy. Later rating
and evidence edits are compared against that baseline; the candidate is
reevaluated from its actual source document. Changing a criterion, weight,
threshold, alternative identity/name/note, title or context requires review,
even when the new scores favor the same alternative. Reordering the same
items does not change the definition. The result does not silently replace
the baseline or approve the new decision.

For local review automation, export a baseline and candidate decision
document, then run:

```sh
node scripts/decision-guard.mjs baseline.json candidate.json
```

The fictional workflow fixtures illustrate the intended two verdicts:

```sh
node scripts/decision-guard.mjs examples/workflow-baseline.json examples/workflow-pass.json
node scripts/decision-guard.mjs examples/workflow-baseline.json examples/workflow-review.json
```

The first candidate changes only a rating evidence note; the second changes
a staged-audit estimate and range. Their expected verdicts are pass and
review respectively. The verification record must capture actual execution
on the precise revision.

The command returns JSON for valid inputs: exit 0 means the modeled
assertions pass, exit 1 means a valid change requires review, and exit 2
means invalid or inaccessible input. A pass does not establish verified
evidence, document authenticity, vendor performance, or approval by a
decision-maker. Use private version-control review for baseline provenance;
the document format is not signed.

See [Decision Regression Guard](docs/DECISION-GUARD.md) for the policy,
change taxonomy, and reproducible workflow, and [related concepts](docs/PRIOR-ART.md)
for a scoped prior-art comparison without novelty claims.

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
explicit export. The strict JSON reader rejects duplicate object keys, including equivalent escaped keys; matrix entry identities are also validated.
Numbers use IEEE-754 binary64 and score differences within 1e-9 are
treated as ties.

[v0.1 private prototype screenshot](docs/preview-desktop.png) · [v0.1 sensitivity analysis](docs/preview-sensitivity.png) · [Verification record](docs/VALIDATION.md)

Screenshots and prior evidence describe the preceding prototype revision;
check the recorded revision before treating them as evidence for v0.2.

![Actual guard reviewing a synthetic regression](docs/guard-review.png)

[MIT license](LICENSE) applies only to this original repository. No rights to other products, brands or private material are granted.
