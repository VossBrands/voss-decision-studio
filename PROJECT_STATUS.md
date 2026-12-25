# Project status

**Private prototype.** Local development and verification of an original
weighted decision workbench. No publication, public distribution license
or remote deployment is authorized within this prototype scope.

## Acceptance evidence

The following criteria are required before claiming a verified prototype.

| Area | Evidence required |
| --- | --- |
| Source model | Strict schema and invalid-input checks; valid original fixtures |
| Scoring | Known synthetic numerical oracles, tie and no-weight cases |
| Thresholds | Failed, incomplete and crossing-range scenarios |
| Robust result | Explicit-range dominance only; missing evidence stays visible |
| Sensitivity | Proportional discrete weights, no unsupported exact-switch claim |
| Editor | Actual browser editing, matrix updates and validation behavior |
| Outputs | Local source round-trip, deterministic recomputed reports |
| Presentation | Accessible labels, keyboard and narrow-screen checks |
| Preview | Intended static resources only, local development boundary |
| Independent review | Exact revision checked, material findings corrected |

## Observed evidence

The initial report module's six targeted Node tests passed in the development
environment, covering normalization/recomputation, modeled statuses, hostile
text containment in Markdown, empty documents, invalid documents and
untrusted analysis arguments. This is module-level evidence, not an
assertion that the integrated application has passed all tests.

Integrated candidate: 83/83 automated tests passed under Node 24.24.0 (Linux cloud) and Node 26.13.1 (Windows), no skips or failures. Actual Edge browser smoke passed under an isolated profile, including the self-contained offline HTML. See [validation evidence](docs/VALIDATION.md), [workbench](docs/preview-desktop.png) and [sensitivity](docs/preview-sensitivity.png). GitHub feature CI and owner concept approval remain pending. No public deployment or public license.

## Scope limitations

No real-world market comparisons, network evidence evaluation, account
system, paid services, external dependencies or autonomous decision approval.
