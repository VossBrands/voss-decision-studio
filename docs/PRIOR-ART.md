# Related concepts and scope of differentiation

This limited concept review considered descriptions on public project
repository pages. The purpose is to place Decision Studio's original
implementation in context, not establish novelty, patentability or competitive
superiority. Descriptions are paraphrased; no source implementations,
documentation text, templates or visual assets from these repositories
were copied into the prototype.

| Public project | Concept described on the repository page | Relevance to this prototype |
| --- | --- | --- |
| [MarwanMaher0/decision-matrix](https://github.com/MarwanMaher0/decision-matrix) | Browser-based evaluation of build-versus-buy and tooling alternatives, including weighting, mandatory conditions, sensitivity and a decision record. | This overlaps substantially with the original Decision Studio workbench. A weighted matrix together with a report is not, by itself, a meaningful originality claim. |
| [oosuhada/evidence-scenario-engine](https://github.com/oosuhada/evidence-scenario-engine) | A scenario-modeling environment combining explicit assumptions, reproducible computation, sensitivity exploration and records of decisions. | Evidence and scenario reasoning are established concepts; we should not characterize their combination as unique. |
| [thekaveh/GuideArch](https://github.com/thekaveh/GuideArch) | Architecture alternative evaluation using fuzzy multi-criteria methods, with several implementations checked against a shared specification. | Multi-criteria architecture decision analysis and conformance testing have public precedents. Decision Studio's weighted linear approach is a different, deliberately bounded model, not a claim of superiority. |
| [adr/madr](https://github.com/adr/madr) | A Markdown format and templates for documenting architecture choices. | Recording a decision and its rationale in a repository is an established documentation practice, independent of a scoring model. |

## What this prototype is trying to add

The v0.2 hypothesis is a decision-specific regression guard rather than
another decision-matrix interface. A reviewer explicitly chooses the
alternative and policy to preserve; a normalized versioned baseline becomes
a repeatable assertion about future candidate assessments. A deterministic
local check evaluates unchanged definitions, completeness, leadership and
margin, optional interval dominance, and evidence-note presence. Rating
changes are identified without exposing raw values in the guard's field-change
list. A changed decision definition requires review even when the new
ranking supports the same alternative.

The potentially useful distinction is treating an engineering decision
assessment as an explicit regression assertion with a stable baseline and
a machine-readable review verdict. It is a design hypothesis, not evidence
that none of the projects above, or any other public or private project,
offers comparable capabilities. We did not perform a comprehensive
feature audit, execute these projects, examine their complete history,
benchmark implementations, or investigate every decision-analysis tool.

No affiliation, endorsement, legal clearance, verified comparative claim
or public distribution authorization follows from these links. The implementation should be evaluated through actual reproducible use before drawing
conclusions about utility.
