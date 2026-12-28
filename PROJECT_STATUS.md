# Project status

**Experimental v0.2.0 public prerelease.** The original v0.1 prototype was
private. The subsequent v0.2.0 release is published under the repository's
[MIT license](LICENSE), with a [public static demo](https://vossbrands.github.io/voss-decision-studio/).
See the [release verification](#v02-public-release-evidence) below.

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

## Historical v0.1 prototype evidence

The initial report module's six targeted Node tests passed in the development
environment, covering normalization/recomputation, modeled statuses, hostile
text containment in Markdown, empty documents, invalid documents and
untrusted analysis arguments. This is module-level evidence, not an
assertion that the integrated application has passed all tests.

Integrated candidate: 83/83 automated tests passed under Node 24.24.0 (Linux cloud) and Node 26.13.1 (Windows), no skips or failures. Actual Edge browser smoke passed under an isolated profile, including the self-contained offline HTML. See [validation evidence](docs/VALIDATION.md), [workbench](docs/preview-desktop.png) and [sensitivity](docs/preview-sensitivity.png). These were private-prototype results, not evidence of public availability or of the later v0.2 release.

## Scope limitations

No real-world market comparisons, network evidence evaluation, account
system, paid services, external dependencies or autonomous decision approval.

## v0.2 public release evidence

- The [experimental prerelease v0.2.0](https://github.com/VossBrands/voss-decision-studio/releases/tag/v0.2.0)
  points to commit `4dc42fb853f89c97dfee30cb03bb8ac01f9dbaa5`.
- [Release-commit CI run 51838027559](https://github.com/VossBrands/voss-decision-studio/actions/runs/51838027559):
  successful on Node.js 22.24.0, 155 tests passed, zero failures or skips.
- [Pages deployment run 51840458321](https://github.com/VossBrands/voss-decision-studio/actions/runs/51840458321):
  build, deployment and status-report jobs succeeded. The public demo was
  opened again on 2026-12-28, showing the v0.2 experimental workbench,
  fictional example and regression-guard controls. This was a read-only
  availability check, not a new end-to-end browser test.
- The release notes record the original hosted browser smoke and examined
  source/history credential-indicator audit; these historical results were
  not independently repeated in this documentation update. See the full
  [validation record](docs/VALIDATION.md) and [prior-art review](docs/PRIOR-ART.md).

This is a prerelease, not a certification, independently verified market
comparison, production service commitment, or autonomous decision authority.
